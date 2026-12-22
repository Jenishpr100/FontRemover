use std::cell::{Cell, RefCell};

use serde_json::{Value, json};
use exports::sunbird::plugin::{commands_handler::Outcome, rewrite_handler::Verdict};
use sunbird::plugin::{
    commands::{self, Command},

    discord::{Endpoint, Method, Pattern, Request, Response, Route},
    discord_write::{Interceptor, intercept_responses},
    entities::Body,
    gateway::{Filter, Payload, Subscription},
    host::{current_user, defer, now, sleep},
    log::{Level, write},
    rewrite::{enqueue, intercept},

    settings::{self, Choice, Kind, Select, Spec, SwitchSpec, define},
    stores::{Cell as Sql, sql},
    types::Place,
    ui::{current_place, toast},
};

use crate::convert::{self, Opts, SAMPLE};
use crate::walk::{Cache, Cfg, Run, routes};

/// A blocking hook is killed after 100 ms of CPU, so each allows itself less.
const HOOK: (u64, u64) = (40, 65);
const SLOW_HOOK: (u64, u64) = (400, 700);
const MAX_PAYLOAD: usize = 2_000_000;

thread_local! {
    static CFG: Cell<Cfg> = Cell::new(Cfg::default());
    static CACHE: RefCell<Cache> = RefCell::new(Cache::default());
    static RAN_SHORT: Cell<bool> = const { Cell::new(false) };
    static SUBS: RefCell<Vec<Subscription>> = const { RefCell::new(Vec::new()) };
    static ROUTES: RefCell<Vec<Interceptor>> = const { RefCell::new(Vec::new()) };
    static COMMAND: RefCell<Option<Command>> = const { RefCell::new(None) };
}

/// Index is the subscription tag.
const EVENTS: &[&str] = &[
    "MESSAGE_CREATE", "MESSAGE_UPDATE", // 0..2 messages
    "GUILD_CREATE", "INITIAL_GUILD", // 2..4 guilds
    "READY", // 4
    "GUILD_MEMBER_ADD", "GUILD_MEMBER_UPDATE", "GUILD_MEMBERS_CHUNK", "GUILD_MEMBER_LIST_UPDATE",
    "PRESENCE_UPDATE", "PRESENCES_REPLACE", "RELATIONSHIP_ADD", "THREAD_MEMBERS_UPDATE",
    "MESSAGE_REACTION_ADD", "TYPING_START", "VOICE_STATE_UPDATE", "CHANNEL_RECIPIENT_ADD", // 5..17 people
    "CHANNEL_CREATE", "CHANNEL_UPDATE", "THREAD_CREATE", "THREAD_UPDATE", // 17..21 channels
    "THREAD_LIST_SYNC", // 21
    "GUILD_ROLE_CREATE", "GUILD_ROLE_UPDATE", // 22..24
    "GUILD_UPDATE", // 24
    "GUILD_SCHEDULED_EVENT_CREATE", "GUILD_SCHEDULED_EVENT_UPDATE", "STAGE_INSTANCE_CREATE", "STAGE_INSTANCE_UPDATE", // 25..29
    "VOICE_CHANNEL_STATUS_UPDATE", // 29
];

fn load_cfg() {
    let on = |key: &str, default: bool| match settings::get(key) {
        settings::Value::Switch(v) => v,
        _ => default,
    };
    let d = Cfg::default();
    CFG.set(Cfg {
        enabled: on("enabled", d.enabled),
        super_mode: matches!(settings::get("mode"), settings::Value::Text(m) if m == "super"),
        messages: on("messages", d.messages),
        usernames: on("usernames", d.usernames),
        lookalikes: on("lookalikes", d.lookalikes),
        profiles: on("profiles", d.profiles),
        name_fonts: on("nameFonts", d.name_fonts),
        startup: on("startup", d.startup),
        names: on("names", d.names),
        cached: on("cached", d.cached),
        debug: on("debug", d.debug),
    });
}

fn define_settings() {
    let spec = |key: &str, title: &str, description: &str, kind: Kind| Spec {
        key: key.into(),
        title: title.into(),
        description: Some(description.into()),
        kind,
    };
    let switch = |default| Kind::Switch(SwitchSpec { default, holds: None });
    let choice = |value: &str, label: &str| Choice { value: value.into(), label: label.into() };
    define(&[
        spec("enabled", "Enable Fontremover", "Convert stylized text in this client only.", switch(true)),
        spec("mode", "Conversion mode", "Standard: stylized and look-alike letters. Super: also transliterate Cyrillic, Greek, Hebrew, Arabic, kana.",
            Kind::Select(Select { options: vec![choice("standard", "Standard"), choice("super", "Super")], default: "standard".into() })),
        spec("messages", "Messages", "Message text, replies, embeds, forwarded messages, polls.", switch(true)),
        spec("usernames", "Display names", "Display names and server nicknames on received messages.", switch(true)),
        spec("lookalikes", "Look-alike letters", "Also decode text built from other alphabets, such as \u{285}\u{25b}\u{2118}\u{267}, and upside-down text.", switch(true)),
        spec("profiles", "Bios and pronouns", "Profile bio, pronouns and custom status of other people.", switch(true)),
        spec("nameFonts", "Remove name fonts", "Show Nitro name styles in the normal font.", switch(true)),
        spec("startup", "Names at startup (experimental)", "Also convert names in the data Discord loads while connecting. Turn on only if DM or friend names stay stylized, then restart Discord.", switch(false)),
        spec("names", "Channel / role / server names", "Also threads, forum tags, events, group chats and voice channel statuses.", switch(true)),
        spec("cached", "Fix saved messages", "Also convert messages Phoenix already stored on this PC when you open a channel.", switch(true)),
        spec("debug", "Debug logging", "", switch(false)),
        spec("preview", "Preview conversion", "Shows a sample converted with the current mode.", Kind::Button(None)),
    ]);
}

fn dbg(text: impl FnOnce() -> String) {
    if CFG.get().debug {
        write(Level::Debug, &format!("[Fontremover] {}", text()));
    }
}

/// Runs `f` with a fresh time budget.
fn run<T>(budget: (u64, u64), f: impl FnOnce(&mut Run) -> T) -> (T, bool) {
    CACHE.with_borrow_mut(|cache| {
        let start = now();
        let mut run = Run {
            cfg: CFG.get(),
            cache,
            me: current_user().map(|id| id.to_string()),
            now,
            hurry: start + budget.0,
            deadline: start + budget.1,
            ran_short: false,
            changed: false,
        };
        let out = f(&mut run);
        if run.ran_short {
            RAN_SHORT.set(true);
        }
        (out, run.changed)
    })
}

fn gateway(tag: u32, payload: &Payload) {
    let text = payload.json().to_text();
    // Plain ASCII holds nothing to convert.
    let styled = text.contains("\"display_name_styles\":{");
    if text.is_ascii() && !text.contains("][") && !styled {
        return;
    }
    if text.len() > MAX_PAYLOAD {
        return dbg(|| format!("skipped a {} byte {}", text.len(), EVENTS[tag as usize]));
    }
    let Ok(mut data) = serde_json::from_str::<Value>(&text) else { return };
    let ((), changed) = run(HOOK, |r| match tag {
        0 | 1 => r.message(&mut data, 0),
        2 | 3 => r.guild(&mut data),
        4 => r.ready(&mut data),
        5..=16 => r.people(&mut data, 0),
        17..=20 => {
            r.channel(&mut data);
            r.people(&mut data, 0);
        }
        21 => r.threads(&mut data),
        22 | 23 => r.role(&mut data),
        24 => r.server(&mut data),
        25..=28 => r.event(&mut data),
        29 => r.voice_status(&mut data),
        _ => {}
    });
    if changed && let Err(err) = sunbird::plugin::rewrite::set_raw_json(payload, &data.to_string()) {
        dbg(|| format!("rewrite refused: {err:?}"));
    }
}

async fn fix_saved(channel: u64, guild: Option<u64>) {
    let query = "SELECT k, CAST(v AS TEXT) AS v FROM messages WHERE k GLOB ? ORDER BY k DESC LIMIT 200";
    let rows = match sql(query.to_string(), vec![format!("{channel:020}:*")]).await {
        Ok(rows) => rows.rows,
        Err(err) => return write(Level::Warn, &format!("[Fontremover] saved-message pass failed: {err}")),
    };
    let (mut fixed, mut since) = (0, now());
    let total = rows.len();
    for row in rows {
        if now() - since > 150 {
            sleep(10).await;
            since = now();
        }
        let [Sql::Text(key), Sql::Text(value)] = row.as_slice() else { continue };
        let Ok(stored) = serde_json::from_str::<Value>(value) else { continue };
        let Some(content) = stored.get("content").and_then(Value::as_str) else { continue };
        let (next, _) = run(SLOW_HOOK, |r| r.text(content));
        if next == content {
            continue;
        }
        let Some(id) = key.split(':').nth(1) else { continue };
        let mut update = json!({ "id": id.trim_start_matches('0'), "channel_id": channel.to_string(), "content": next });
        if let Some(guild) = guild {
            update["guild_id"] = json!(guild.to_string());
        }
        match enqueue("MESSAGE_UPDATE", &update.to_string()) {
            Ok(()) => fixed += 1,
            Err(err) => dbg(|| format!("saved message skipped: {err:?}")),
        }
    }
    dbg(|| format!("saved messages checked: {total} converted: {fixed}"));
}

async fn watch_channel() {
    let mut seen = None;
    loop {
        let cfg = CFG.get();
        let Place { channel, guild } = current_place();
        match channel {
            Some(channel) if cfg.enabled && cfg.messages && cfg.cached => {
                let key = Some((channel, cfg.super_mode));
                if key != seen || RAN_SHORT.get() {
                    seen = key;
                    RAN_SHORT.set(false);
                    sleep(700).await;
                    fix_saved(channel, guild).await;
                }
            }
            _ => seen = None,
        }
        sleep(1000).await;
    }
}

struct Fontremover;

#[sunbird_sdk::plugin(
    grants: [rewrite, discord_write],
    description: "Display-only: converts stylized Unicode text into readable text (Standard) or Latin transliteration (Super)",
    version: "0.5.0",
    author: "Fontremover",
)]
impl Plugin for Fontremover {
    async fn init() -> Result<(), String> {
        define_settings();
        load_cfg();
        convert::warm_up();
        let all = Filter { channel: None, guild: None, author: None };
        let startup = CFG.get().startup;
        for (tag, event) in EVENTS.iter().enumerate() {
            if *event == "READY" && !startup {
                continue;
            }
            match intercept(tag as u32, event, all) {
                Ok(sub) => SUBS.with_borrow_mut(|s| s.push(sub)),
                Err(err) => dbg(|| format!("event not in this build: {event} ({err:?})")),
            }
        }
        for prefix in ["/channels/", "/guilds/", "/users/", "/invites/"] {
            let route = Route { method: None, endpoint: Endpoint::Path(Pattern { prefix: prefix.into(), suffix: None }) };
            let hook = intercept_responses(0, &route);
            ROUTES.with_borrow_mut(|r| r.push(hook));
        }
        match commands::register(0, "fontremover", "Toggle Fontremover on or off", None) {
            Ok(command) => COMMAND.set(Some(command)),
            Err(err) => write(Level::Warn, &format!("[Fontremover] no command: {err:?}")),
        }
        defer(0, 0);
        Ok(())
    }

    async fn deferred(_tag: u32, _id: u64) {
        watch_channel().await;
    }

    fn rewrite(tag: u32, payload: &Payload) -> Verdict {
        if CFG.get().enabled {
            gateway(tag, payload);
        }
        Verdict::Keep
    }

    async fn discord_rewrite_response(_tag: u32, request: Request, status: u16, body: &Body) -> Option<Response> {
        if !CFG.get().enabled || !(200..300).contains(&status) {
            return None;
        }
        let (history, profile, places) = routes(request.method == Method::Get, request.method == Method::Post, &request.path);
        if !(history || profile || places) {
            return None;
        }
        let text = body.text()?;
        let mut data: Value = serde_json::from_str(&text).ok()?;
        let ((), changed) = run(SLOW_HOOK, |r| {
            if history {
                r.response(&mut data);
            }
            if profile {
                r.profile(&mut data, &request.path);
            }
            if places {
                r.places(&mut data);
            }
        });
        if !changed {
            return None;
        }
        dbg(|| format!("converted {}", request.path.split('?').next().unwrap_or_default()));
        Some(Response { status, body: data.to_string() })
    }

    async fn setting_changed(_key: String, _value: settings::Value) {
        load_cfg();
    }

    async fn setting_pressed(key: String) {
        if key == "preview" {
            let cfg = CFG.get();
            toast(&convert::convert(SAMPLE, Opts { super_mode: cfg.super_mode, lookalikes: cfg.lookalikes }, false));
        }
    }

    async fn command(_tag: u32, _args: String, _place: Place) -> Outcome {
        toast("Use Settings → Sunbird → Fontremover to toggle.");
        Outcome::None
    }
}
