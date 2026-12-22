//! Walks Discord's JSON and converts only what is shown to the user.
use std::collections::HashMap;

use serde_json::Value;

use crate::convert::{self, Opts};

#[derive(Clone, Copy)]
pub struct Cfg {
    pub enabled: bool,
    pub super_mode: bool,
    pub messages: bool,
    pub usernames: bool,
    pub lookalikes: bool,
    pub profiles: bool,
    pub name_fonts: bool,
    pub startup: bool,
    pub names: bool,
    pub cached: bool,
    pub debug: bool,
}

impl Default for Cfg {
    fn default() -> Self {
        Self {
            enabled: true, super_mode: false, messages: true, usernames: true, lookalikes: true, profiles: true,
            name_fonts: true, startup: false, names: true, cached: true, debug: false,
        }
    }
}

#[derive(Default)]
pub struct Cache {
    map: HashMap<(Opts, String), String>,
    bytes: usize,
}

/// One hook's run: its settings, its time limits and what it found.
pub struct Run<'a> {
    pub cfg: Cfg,
    pub cache: &'a mut Cache,
    pub me: Option<String>,
    pub now: fn() -> u64,
    pub hurry: u64,
    pub deadline: u64,
    pub ran_short: bool,
    pub changed: bool,
}

impl Run<'_> {
    pub fn text(&mut self, text: &str) -> String {
        if text.is_ascii() && !text.contains("][") {
            return text.to_string();
        }
        let key = (Opts { super_mode: self.cfg.super_mode, lookalikes: self.cfg.lookalikes }, text.to_string());
        if let Some(hit) = self.cache.map.get(&key) {
            return hit.clone();
        }
        let now = (self.now)();
        if now > self.deadline {
            self.ran_short = true;
            return text.to_string();
        }
        let quick = now > self.hurry;
        let result = convert::convert(text, key.0, quick);
        if quick {
            self.ran_short = true;
            return result;
        }
        if self.cache.map.len() >= 5000 || self.cache.bytes > 2_000_000 {
            self.cache.map.clear();
            self.cache.bytes = 0;
        }
        self.cache.bytes += key.1.len() + result.len();
        self.cache.map.insert(key, result.clone());
        result
    }

    fn set_str(&mut self, obj: &mut Value, key: &str) {
        let Some(Value::String(old)) = obj.get_mut(key) else { return };
        let new = self.text(old);
        if new != *old {
            *old = new;
            self.changed = true;
        }
    }

    fn set_in(&mut self, obj: &mut Value, inner: &str, key: &str) {
        if let Some(v) = obj.get_mut(inner) {
            self.set_str(v, key);
        }
    }

    fn set_each(&mut self, obj: &mut Value, list: &str, keys: &[&str]) {
        for item in items(obj, list) {
            for key in keys {
                self.set_str(item, key);
            }
        }
    }

    pub fn people(&mut self, node: &mut Value, depth: usize) {
        if depth > 12 {
            return;
        }
        match node {
            Value::Array(list) => {
                for n in list {
                    self.people(n, depth + 1);
                }
                return;
            }
            Value::Object(_) => {}
            _ => return,
        }
        if let Some(me) = &self.me {
            let is = |v: Option<&Value>| v.and_then(Value::as_str) == Some(me.as_str());
            if is(node.get("id")) || is(node.get("user_id")) || is(node.get("user").and_then(|u| u.get("id"))) {
                return;
            }
        }
        if self.cfg.usernames {
            self.set_str(node, "global_name");
            self.set_str(node, "nick");
        }
        if self.cfg.profiles {
            self.set_str(node, "bio");
            self.set_str(node, "pronouns");
            for a in items(node, "activities") {
                self.set_str(a, "state");
                if a.get("type").and_then(Value::as_i64) != Some(4) {
                    self.set_str(a, "details");
                }
            }
        }
        if self.cfg.name_fonts
            && let Some(style) = node.get_mut("display_name_styles")
            && !style.is_null()
        {
            *style = Value::Null;
            self.changed = true;
        }
        if self.cfg.usernames {
            self.set_in(node, "primary_guild", "tag");
            self.set_in(node, "clan", "tag");
        }
        if let Value::Object(map) = node {
            for child in map.values_mut() {
                self.people(child, depth + 1);
            }
        }
    }

    fn people_at(&mut self, obj: &mut Value, key: &str) {
        if let Some(v) = obj.get_mut(key) {
            self.people(v, 0);
        }
    }

    fn components(&mut self, list: &mut Value, depth: usize) {
        let Value::Array(list) = list else { return };
        if depth > 6 {
            return;
        }
        for c in list {
            for key in ["label", "placeholder", "content", "description"] {
                self.set_str(c, key);
            }
            self.set_each(c, "options", &["label", "description"]);
            if let Some(a) = c.get_mut("accessory") {
                let mut one = Value::Array(vec![a.take()]);
                self.components(&mut one, depth + 1);
                *a = one[0].take();
            }
            if let Some(inner) = c.get_mut("components") {
                self.components(inner, depth + 1);
            }
        }
    }

    fn body(&mut self, msg: &mut Value) {
        self.set_str(msg, "content");
        for e in items(msg, "embeds") {
            self.set_str(e, "title");
            self.set_str(e, "description");
            self.set_in(e, "author", "name");
            self.set_in(e, "footer", "text");
            self.set_in(e, "provider", "name");
            self.set_each(e, "fields", &["name", "value"]);
        }
        if let Some(c) = msg.get_mut("components") {
            self.components(c, 0);
        }
        self.set_each(msg, "sticker_items", &["name"]);
        if let Some(poll) = msg.get_mut("poll") {
            self.set_in(poll, "question", "text");
            for a in items(poll, "answers") {
                self.set_in(a, "poll_media", "text");
            }
        }
    }

    pub fn message(&mut self, msg: &mut Value, depth: usize) {
        if !msg.is_object() || depth > 2 {
            return;
        }
        if self.cfg.messages {
            self.body(msg);
            for s in items(msg, "message_snapshots") {
                if let Some(m) = s.get_mut("message") {
                    self.body(m);
                }
            }
        }
        for key in ["author", "member", "mentions", "interaction_metadata"] {
            self.people_at(msg, key);
        }
        if let Some(i) = msg.get_mut("interaction") {
            self.people_at(i, "user");
        }
        if let Some(t) = msg.get_mut("thread") {
            self.channel(t);
        }
        if let Some(r) = msg.get_mut("referenced_message") {
            self.message(r, depth + 1);
        }
    }

    pub fn channel(&mut self, c: &mut Value) {
        if !self.cfg.names {
            return;
        }
        for key in ["name", "topic", "status"] {
            self.set_str(c, key);
        }
        self.set_each(c, "available_tags", &["name"]);
    }

    fn channels_at(&mut self, obj: &mut Value, key: &str) {
        for c in items(obj, key) {
            self.channel(c);
        }
    }

    fn server_names(&mut self, g: &mut Value) {
        if !self.cfg.names {
            return;
        }
        self.set_str(g, "name");
        self.set_in(g, "properties", "name");
        for list in ["roles", "channels", "threads"] {
            self.set_each(g, list, &["name"]);
        }
    }

    pub fn server(&mut self, g: &mut Value) {
        if !self.cfg.names {
            return;
        }
        self.set_str(g, "name");
        self.set_str(g, "description");
        self.set_in(g, "properties", "name");
        self.set_in(g, "properties", "description");
        self.channels_at(g, "channels");
        self.channels_at(g, "threads");
        self.set_each(g, "roles", &["name"]);
    }

    pub fn event(&mut self, e: &mut Value) {
        if !self.cfg.names {
            return;
        }
        for key in ["name", "description", "topic"] {
            self.set_str(e, key);
        }
        self.set_in(e, "entity_metadata", "location");
    }

    pub fn guild(&mut self, g: &mut Value) {
        self.server_names(g);
        self.people(g, 0);
        self.server(g);
        for list in ["guild_scheduled_events", "stage_instances"] {
            for e in items(g, list) {
                self.event(e);
            }
        }
    }

    pub fn threads(&mut self, p: &mut Value) {
        self.channels_at(p, "threads");
        self.people(p, 0);
    }

    pub fn role(&mut self, p: &mut Value) {
        if self.cfg.names {
            self.set_in(p, "role", "name");
        }
    }

    pub fn voice_status(&mut self, p: &mut Value) {
        if self.cfg.names {
            self.set_str(p, "status");
        }
    }

    pub fn ready(&mut self, ready: &mut Value) {
        if let Some(id) = ready.get("user").and_then(|u| u.get("id")).and_then(Value::as_str) {
            self.me = Some(id.to_string());
        }
        for key in ["users", "relationships", "private_channels", "guilds", "merged_members"] {
            self.people_at(ready, key);
        }
        for g in items(ready, "guilds") {
            self.server(g);
        }
        self.channels_at(ready, "private_channels");
    }

    /// Profile popouts, friend list, DM list.
    pub fn profile(&mut self, data: &mut Value, path: &str) {
        self.people(data, 0);
        if path.contains("/users/@me/channels")
            && let Value::Array(list) = data
        {
            for c in list {
                self.channel(c);
            }
        }
    }

    /// Channel lists, forum posts, invites and welcome screens.
    pub fn places(&mut self, data: &mut Value) {
        if let Value::Array(list) = data {
            for c in list {
                self.channel(c);
            }
            return;
        }
        match data.get_mut("threads") {
            Some(Value::Array(list)) => {
                for c in list {
                    self.channel(c);
                }
            }
            Some(Value::Object(map)) => {
                for t in map.values_mut() {
                    if let Some(m) = t.get_mut("first_message") {
                        self.message(m, 0);
                    }
                    self.people_at(t, "owner");
                }
            }
            _ => {}
        }
        for m in items(data, "first_messages") {
            self.message(m, 0);
        }
        if self.cfg.names {
            self.set_in(data, "guild", "name");
            self.set_in(data, "guild", "description");
            self.set_in(data, "channel", "name");
            self.set_in(data, "profile", "name");
        }
        self.people_at(data, "inviter");
        self.people_at(data, "members");
        if !self.cfg.names {
            return;
        }
        self.set_str(data, "description");
        for list in ["prompts", "welcome_channels"] {
            for item in items(data, list) {
                self.set_str(item, "title");
                self.set_str(item, "description");
                self.set_each(item, "options", &["title", "description"]);
            }
        }
    }

    /// History, search, pins, send and edit.
    pub fn response(&mut self, node: &mut Value) {
        match node {
            Value::Array(list) => {
                for n in list {
                    self.response(n);
                }
            }
            Value::Object(_) => {
                if node.get("channel_id").is_some_and(Value::is_string) && node.get("author").is_some_and(|a| !a.is_null()) {
                    return self.message(node, 0);
                }
                for key in ["items", "message", "messages"] {
                    if let Some(v) = node.get_mut(key) {
                        self.response(v);
                    }
                }
            }
            _ => {}
        }
    }
}

fn items<'a>(obj: &'a mut Value, key: &str) -> std::slice::IterMut<'a, Value> {
    match obj.get_mut(key) {
        Some(Value::Array(list)) => list.iter_mut(),
        _ => Default::default(),
    }
}

/// Which of the response converters run for a request, in the JS plugin's order.
pub fn routes(method_get: bool, method_post: bool, path: &str) -> (bool, bool, bool) {
    let p = path.split('?').next().unwrap_or(path);
    let guild = p.starts_with("/guilds/");
    let history = p.contains("/messages")
        || (p.starts_with("/channels/") && p.ends_with("/pins"))
        || p.ends_with("/users/@me/mentions");
    let profile = (p.starts_with("/users/") && p.ends_with("/profile"))
        || (method_get
            && (p.ends_with("/users/@me/relationships")
                || p.ends_with("/users/@me/channels")
                || p.contains("/reactions/")
                || (guild && p.contains("/members"))));
    let places = (method_post && p.ends_with("/post-data"))
        || (method_get
            && (p.contains("/threads")
                || p.starts_with("/invites/")
                || (guild && ["/channels", "/roles", "/onboarding", "/welcome-screen"].iter().any(|e| p.ends_with(e)))));
    (history, profile, places)
}
