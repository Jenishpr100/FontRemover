// @description Display-only: converts stylized Unicode text into readable text (Standard) or Latin transliteration (Super)
// @version 0.4.0
// @author Fontremover
// @permissions gateway discord

"use strict";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const settings = phoenix.settings.define({
  enabled:   { type: "switch", title: "Enable Fontremover", description: "Convert stylized text in this client only.", default: true },
  mode: {
    type: "select",
    title: "Conversion mode",
    description: "Standard: stylized Latin only. Super: also transliterate Cyrillic, Greek, Hebrew, Arabic, kana.",
    options: [
      { value: "standard", label: "Standard" },
      { value: "super", label: "Super" },
    ],
    default: "standard",
  },
  messages:  { type: "switch", title: "Messages", description: "Message text, replies, embeds, forwarded messages, polls.", default: true },
  usernames: { type: "switch", title: "Display names", description: "Display names and server nicknames on received messages.", default: true },
  profiles:  { type: "switch", title: "Bios and pronouns", description: "Profile bio, pronouns and custom status of other people.", default: true },
  nameFonts: { type: "switch", title: "Remove name fonts", description: "Show Nitro name styles in the normal font.", default: true },
  startup:   { type: "switch", title: "Names at startup (experimental)", description: "Also convert names in the data Discord loads while connecting. Turn on only if DM or friend names stay stylized, then restart Discord.", default: false },
  names:     { type: "switch", title: "Channel / role / server names", description: "Applied when the server data loads (experimental).", default: true },
  cached:    { type: "switch", title: "Fix saved messages", description: "Also convert messages Phoenix already stored on this PC when you open a channel.", default: true },
  debug:     { type: "switch", title: "Debug logging", default: false },
  preview: {
    type: "button",
    title: "Preview conversion",
    description: "Shows a sample converted with the current mode.",
    onPress() {
      phoenix.ui.toast(convertText("𝓗𝓮𝓵𝓵𝓸 Ｈｅｌｌｏ Ⓗⓔⓛⓛⓞ ᴴᵉˡˡᵒ Привет Γειά שלום こんにちは"));
    },
  },
});

function dbg(...a) { if (settings.debug) phoenix.log.debug("[Fontremover]", ...a); }
const isSuper = () => settings.mode === "super";

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

const SMALL_CAPS = {
  "ᴀ":"a","ʙ":"b","ᴄ":"c","ᴅ":"d","ᴇ":"e","ꜰ":"f","ɢ":"g","ʜ":"h","ɪ":"i","ᴊ":"j","ᴋ":"k","ʟ":"l","ᴍ":"m",
  "ɴ":"n","ᴏ":"o","ᴘ":"p","ʀ":"r","ꜱ":"s","ᴛ":"t","ᴜ":"u","ᴠ":"v","ᴡ":"w","ʏ":"y","ᴢ":"z","ꞯ":"q",
};

function pairs(str) { const m = {}; for (const p of str.trim().split(/\s+/)) m[p[0]] = p.slice(1); return m; }
function words(str) { const m = {}; const t = str.trim().split(/\s+/); for (let i = 0; i < t.length; i += 2) m[t[i]] = t[i + 1]; return m; }

const CYRILLIC = Object.assign(pairs(
  "аa бb вv гg дd еe жzh зz иi йy кk лl мm нn оo пp рr сs тt уu фf хkh цts чch шsh щshch ыy эe юyu яya іi"
), { "ё":"yo","ї":"yi","є":"ye","ґ":"g","ь":"","ъ":"" });

const GREEK = words("α a β v γ g δ d ε e ζ z η i θ th ι i κ k λ l μ m ν n ξ x ο o π p ρ r σ s ς s τ t υ y φ f χ ch ψ ps ω o");
const HEBREW = words("א ' ב b ג g ד d ה h ו v ז z ח ch ט t י y כ k ך k ל l מ m ם m נ n ן n ס s ע ' פ p ף f צ ts ץ ts ק k ר r ש sh ת t");
const ARABIC = words("ا a ب b ت t ث th ج j ح h خ kh د d ذ dh ر r ز z س s ش sh ص s ض d ط t ظ z ع ' غ gh ف f ق q ك k ل l م m ن n ه h و w ي y ة a ء ' ى a أ a إ i آ aa ئ ' ؤ '");

const KANA = words(
  "あ a い i う u え e お o か ka き ki く ku け ke こ ko が ga ぎ gi ぐ gu げ ge ご go さ sa し shi す su せ se そ so " +
  "ざ za じ ji ず zu ぜ ze ぞ zo た ta ち chi つ tsu て te と to だ da ぢ ji づ zu で de ど do な na に ni ぬ nu ね ne の no " +
  "は ha ひ hi ふ fu へ he ほ ho ば ba び bi ぶ bu べ be ぼ bo ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ま ma み mi む mu め me も mo " +
  "や ya ゆ yu よ yo ら ra り ri る ru れ re ろ ro わ wa を o ん n ぁ a ぃ i ぅ u ぇ e ぉ o ゔ vu"
);
const SMALL_Y = { "ゃ": "a", "ゅ": "u", "ょ": "o" };

function toHira(c) {
  const cp = c.codePointAt(0);
  return cp >= 0x30a1 && cp <= 0x30f6 ? String.fromCodePoint(cp - 0x60) : c;
}

function kanaStep(chars, i, out) {
  const c = toHira(chars[i]);
  if (chars[i] === "ー") { const m = out.match(/[aiueo]$/); return { i: i + 1, out: out + (m ? m[0] : "") }; }
  if (c === "っ") {
    const n = chars[i + 1] ? KANA[toHira(chars[i + 1])] : null;
    return { i: i + 1, out: n ? out + (n === "chi" ? "t" : n[0]) : out };
  }
  const r = KANA[c];
  if (r === undefined) return null;
  const nxt = chars[i + 1] ? toHira(chars[i + 1]) : "";
  if (nxt && SMALL_Y[nxt] && r.endsWith("i")) {
    const stem = ["chi", "shi", "ji"].includes(r) ? r.slice(0, -1) : r.slice(0, -1) + "y";
    return { i: i + 2, out: out + stem + SMALL_Y[nxt] };
  }
  return { i: i + 1, out: out + r };
}

// ---------------------------------------------------------------------------
// Standard mode
// ---------------------------------------------------------------------------

function isDecorative(cp) {
  return (
    (cp >= 0x1d400 && cp <= 0x1d7ff) || (cp >= 0xff01 && cp <= 0xff5e) ||
    (cp >= 0x2460 && cp <= 0x24ff) || (cp >= 0x1f130 && cp <= 0x1f189) ||
    (cp >= 0x1d2c && cp <= 0x1d6a) || (cp >= 0x2070 && cp <= 0x209f) ||
    (cp >= 0x2100 && cp <= 0x214f) ||
    // the other tiny raised letters: ʰʲʳʷʸ ˡˢˣ ᶜᶠᶻ ⱽ
    (cp >= 0x2b0 && cp <= 0x2b8) || (cp >= 0x2e1 && cp <= 0x2e3) ||
    (cp >= 0x1d9b && cp <= 0x1dbf) || (cp >= 0x2c7c && cp <= 0x2c7d)
  );
}
const KEEP = new Set([0x2122, 0x2120, 0x2116, 0x2117]); // ™ ℠ № ℗

function standardChar(ch) {
  if (SMALL_CAPS[ch]) return SMALL_CAPS[ch];
  const cp = ch.codePointAt(0);
  if (KEEP.has(cp) || !isDecorative(cp)) return ch;
  const n = ch.normalize("NFKC");
  // keep superscript/subscript digits so x⁴ and H₂O keep their meaning
  if (cp >= 0x2070 && cp <= 0x209f && /^[0-9]$/.test(n)) return ch;
  return /^[A-Za-z0-9]+$/.test(n) ? n : ch;
}

function limitCombining(s) {
  return s.replace(/([^\u0300-\u036f])([\u0300-\u036f]{3,})/g, (_, b, m) => b + m.slice(0, 2));
}

// ---------------------------------------------------------------------------
// Super mode
// ---------------------------------------------------------------------------

function superConvert(s) {
  const chars = Array.from(s.normalize("NFC"));
  let out = "";
  let converted = false; // was the previous letter transliterated?
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const cp = ch.codePointAt(0);
    const lower = ch.toLowerCase();
    const upper = ch !== lower;
    const cap = (r) => (upper && r ? r[0].toUpperCase() + r.slice(1) : r);

    if ((cp >= 0x0591 && cp <= 0x05c7) || (cp >= 0x064b && cp <= 0x065f)) continue;
    if (cp >= 0x0300 && cp <= 0x036f && converted) continue; // stress mark on a converted letter
    converted = true;
    if (lower in CYRILLIC) { out += cap(CYRILLIC[lower]); continue; }
    const greek = lower.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (greek in GREEK)    { out += cap(GREEK[greek]); continue; }
    if (ch in HEBREW)      { out += HEBREW[ch]; continue; }
    if (ch in ARABIC)      { out += ARABIC[ch]; continue; }
    if ((cp >= 0x3041 && cp <= 0x3096) || (cp >= 0x30a1 && cp <= 0x30f6) || ch === "ー") {
      const r = kanaStep(chars, i, out);
      if (r) { out = r.out; i = r.i - 1; continue; }
    }
    converted = false;
    out += ch;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Core converter (protects code, URLs, mentions, custom emoji, timestamps)
// ---------------------------------------------------------------------------

const PROTECTED = /```[\s\S]*?```|`[^`\n]+`|https?:\/\/[^\s<>]+|<[@#:&!a][^>\s]*>|<a?:\w+:\d+>|<t:\d+(?::[a-zA-Z])?>/gi;
const cache = new Map();
const CACHE_MAX = 5000;

function convertPlain(s) {
  let out = "";
  for (const ch of s) out += standardChar(ch);
  out = limitCombining(out);
  return isSuper() ? superConvert(out) : out;
}

const linkCount = (s) => (s.match(/https?:/gi) || []).length;

function convertText(text) {
  if (typeof text !== "string" || !/[^\x00-\x7f]/.test(text)) return text;
  try {
    const key = (isSuper() ? "S:" : "N:") + text;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    let result = "", last = 0, m;
    PROTECTED.lastIndex = 0;
    while ((m = PROTECTED.exec(text))) {
      result += convertPlain(text.slice(last, m.index)) + m[0];
      last = m.index + m[0].length;
    }
    result += convertPlain(text.slice(last));
    // Sunbird throws away a whole rewrite that creates a new link (this plugin has
    // no "http" permission), so leave such a string as it was.
    if (linkCount(result) > linkCount(text)) result = text;
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, result);
    return result;
  } catch (err) {
    phoenix.log.warn("[Fontremover] convert failed:", String(err));
    return text;
  }
}

// ---------------------------------------------------------------------------
// Field walkers (mutate only the payload the client is about to render)
// ---------------------------------------------------------------------------

function setStr(obj, key) {
  if (obj && typeof obj[key] === "string") obj[key] = convertText(obj[key]);
}

const myId = () => phoenix.here?.()?.userId || null;

// Converts names and profile text anywhere inside a piece of Discord data.
// Your own account is skipped, so that saving your profile can't overwrite
// your stylized text with plain text.
function convertPeople(node, me = myId(), depth = 0) {
  if (!node || typeof node !== "object" || depth > 12) return;
  if (Array.isArray(node)) { for (const n of node) convertPeople(n, me, depth + 1); return; }
  if (me && (node.id === me || node.user_id === me || node.user?.id === me)) return;

  if (settings.usernames) { setStr(node, "global_name"); setStr(node, "nick"); } // username left alone on purpose
  if (settings.profiles) {
    setStr(node, "bio");
    setStr(node, "pronouns");
    if (Array.isArray(node.activities)) for (const a of node.activities) if (a?.type === 4) setStr(a, "state"); // custom status
  }
  if (settings.nameFonts && node.display_name_styles) node.display_name_styles = null;

  for (const key in node) {
    const child = node[key];
    if (child && typeof child === "object") convertPeople(child, me, depth + 1);
  }
}

function convertMessage(msg, depth = 0) {
  if (!msg || typeof msg !== "object" || depth > 2) return;

  if (settings.messages) {
    setStr(msg, "content");
    if (Array.isArray(msg.embeds)) {
      for (const e of msg.embeds) {
        if (!e) continue;
        setStr(e, "title"); setStr(e, "description");
        if (e.author) setStr(e.author, "name");
        if (e.footer) setStr(e.footer, "text");
        if (Array.isArray(e.fields)) for (const f of e.fields) { setStr(f, "name"); setStr(f, "value"); }
      }
    }
    if (Array.isArray(msg.message_snapshots)) {
      for (const s of msg.message_snapshots) if (s?.message) setStr(s.message, "content");
    }
    if (msg.poll) {
      if (msg.poll.question) setStr(msg.poll.question, "text");
      if (Array.isArray(msg.poll.answers)) for (const a of msg.poll.answers) if (a?.poll_media) setStr(a.poll_media, "text");
    }
  }

  convertPeople(msg.author);
  convertPeople(msg.member);
  convertPeople(msg.mentions);

  if (msg.referenced_message) convertMessage(msg.referenced_message, depth + 1);
}

function onMessage(msg) {
  if (!settings.enabled) return;
  try { convertMessage(msg); } catch (err) { phoenix.log.warn("[Fontremover] message hook failed:", String(err)); }
  // returning nothing passes the mutated payload to Phoenix
}

function onGuild(guild) {
  if (!settings.enabled || !guild) return;
  try {
    if (settings.names) {
      setStr(guild, "name"); setStr(guild.properties, "name");
      if (Array.isArray(guild.channels)) for (const c of guild.channels) { setStr(c, "name"); setStr(c, "topic"); }
      if (Array.isArray(guild.roles)) for (const r of guild.roles) setStr(r, "name"); // untyped; guarded
    }
    convertPeople(guild);
  } catch (err) {
    phoenix.log.warn("[Fontremover] guild hook failed:", String(err));
  }
}

// Member list, member updates, statuses, friends.
function onPeople(payload) {
  if (!settings.enabled) return;
  try { convertPeople(payload); } catch (err) { phoenix.log.warn("[Fontremover] people hook failed:", String(err)); }
}

// The data Discord loads while connecting. "user" (your own account) is not touched.
function onReady(ready) {
  if (!settings.enabled || !ready) return;
  const me = ready.user?.id || myId();
  try {
    for (const key of ["users", "relationships", "private_channels", "guilds", "merged_members"]) convertPeople(ready[key], me);
  } catch (err) {
    phoenix.log.warn("[Fontremover] startup hook failed:", String(err));
  }
}

// Profile popouts, friend list, DM list.
function onProfileResponse(res) {
  if (!settings.enabled || res.status < 200 || res.status >= 300) return;
  try {
    const data = res.json();
    if (!data) return;
    const before = JSON.stringify(data);
    convertPeople(data);
    if (JSON.stringify(data) === before) return;
    dbg("converted profile data", res.path.split("?")[0]);
    return { body: data };
  } catch (err) {
    phoenix.log.warn("[Fontremover] profile hook failed:", String(err));
  }
}

// ---------------------------------------------------------------------------
// Messages loaded from Discord's servers (history, search, pins, send/edit)
// ---------------------------------------------------------------------------

function walkResponse(node) {
  if (Array.isArray(node)) { for (const n of node) walkResponse(n); return; }
  if (!node || typeof node !== "object") return;
  if (typeof node.channel_id === "string" && node.author) { convertMessage(node); return; }
  walkResponse(node.items);    // pins
  walkResponse(node.message);  // one pinned item
  walkResponse(node.messages); // search and inbox
}

function onResponse(res) {
  if (!settings.enabled || res.status < 200 || res.status >= 300) return;
  try {
    const data = res.json();
    if (!data) return;
    const before = JSON.stringify(data);
    walkResponse(data);
    if (JSON.stringify(data) === before) return;
    dbg("converted response", res.method, res.path.split("?")[0]);
    return { body: data };
  } catch (err) {
    phoenix.log.warn("[Fontremover] response hook failed:", String(err));
  }
}

// ---------------------------------------------------------------------------
// Messages already saved on this PC (shown without being downloaded again)
// ---------------------------------------------------------------------------

async function fixSaved(channelId, guildId) {
  const rows = await phoenix.stores.sql(
    "SELECT k, CAST(v AS TEXT) AS v FROM messages WHERE k GLOB ? ORDER BY k DESC LIMIT 200",
    channelId.padStart(20, "0") + ":*"
  );
  let fixed = 0;
  for (const row of rows) {
    try {
      const content = JSON.parse(row.v).content;
      if (typeof content !== "string" || content === "") continue;
      const next = convertText(content);
      if (next === content) continue;
      // The id comes from the key: as a JSON number it could lose digits.
      const id = row.k.split(":")[1].replace(/^0+/, "");
      const update = { id, channel_id: channelId, content: next };
      if (guildId) update.guild_id = guildId;
      phoenix.enqueue(phoenix.gateway.messageUpdate, update);
      fixed++;
    } catch (err) {
      dbg("saved message skipped:", String(err));
    }
  }
  dbg("saved messages checked:", rows.length, "converted:", fixed);
}

let running = true;

async function watchChannel() {
  let seen = "";
  while (running) {
    try {
      const here = phoenix.here?.();
      if (settings.enabled && settings.messages && settings.cached && here?.channelId) {
        const key = here.channelId + ":" + settings.mode;
        if (key !== seen) {
          seen = key;
          await phoenix.sleep(700); // let the channel finish loading
          if (running) await fixSaved(here.channelId, here.guildId);
        }
      } else {
        seen = "";
      }
    } catch (err) {
      phoenix.log.warn("[Fontremover] saved-message pass failed:", String(err));
    }
    await phoenix.sleep(1000);
  }
}

// ---------------------------------------------------------------------------
// Hooks (only the three typed events in phoenix.d.ts; auto-removed on unload)
// ---------------------------------------------------------------------------

phoenix.hook(phoenix.gateway.messageCreate, { before: onMessage });
phoenix.hook(phoenix.gateway.messageUpdate, { before: onMessage });
phoenix.hook(phoenix.gateway.guildCreate,   { before: onGuild });

// Not every Discord build has every event, so hook the ones that exist.
function hookIfPresent(name, before) {
  const event = phoenix.gateway[name];
  if (event) phoenix.hook(event, { before });
  else dbg("event not in this build:", name);
}
hookIfPresent("initialGuild", onGuild);
// Registered only when switched on, so it can't affect connecting otherwise.
if (settings.startup) hookIfPresent("ready", onReady);
for (const name of ["guildMemberAdd", "guildMemberUpdate", "guildMembersChunk", "guildMemberListUpdate",
  "presenceUpdate", "presencesReplace", "relationshipAdd", "threadMembersUpdate", "channelCreate"]) {
  hookIfPresent(name, onPeople);
}

const restRemovers = [
  phoenix.discord.onResponse({ pathIncludes: "/messages" }, onResponse),
  phoenix.discord.onResponse({ pathPrefix: "/channels/", pathSuffix: "/pins" }, onResponse),
  phoenix.discord.onResponse({ pathSuffix: "/users/@me/mentions" }, onResponse),
  phoenix.discord.onResponse({ pathPrefix: "/users/", pathSuffix: "/profile" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathSuffix: "/users/@me/relationships" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathSuffix: "/users/@me/channels" }, onProfileResponse),
];

const removers = [...restRemovers];
removers.push(
  phoenix.commands.register({
    name: "fontremover",
    description: "Toggle Fontremover on or off",
    execute() {
      phoenix.ui.toast("Use Settings → Sunbird → Fontremover to toggle.");
    },
  })
);

phoenix.onUnload(() => {
  running = false;
  for (const r of removers) { try { r(); } catch { /* ignore */ } }
  removers.length = 0;
  cache.clear();
});

watchChannel();
