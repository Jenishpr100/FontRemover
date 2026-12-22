// @description Display-only: converts stylized Unicode text into readable text (Standard) or Latin transliteration (Super)
// @version 0.5.0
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
    description: "Standard: stylized and look-alike letters. Super: also transliterate Cyrillic, Greek, Hebrew, Arabic, kana.",
    options: [
      { value: "standard", label: "Standard" },
      { value: "super", label: "Super" },
    ],
    default: "standard",
  },
  messages:  { type: "switch", title: "Messages", description: "Message text, replies, embeds, forwarded messages, polls.", default: true },
  usernames: { type: "switch", title: "Display names", description: "Display names and server nicknames on received messages.", default: true },
  lookalikes: { type: "switch", title: "Look-alike letters", description: "Also decode text built from other alphabets, such as \u0285\u025B\u2118\u0267, and upside-down text.", default: true },
  profiles:  { type: "switch", title: "Bios and pronouns", description: "Profile bio, pronouns and custom status of other people.", default: true },
  nameFonts: { type: "switch", title: "Remove name fonts", description: "Show Nitro name styles in the normal font.", default: true },
  startup:   { type: "switch", title: "Names at startup (experimental)", description: "Also convert names in the data Discord loads while connecting. Turn on only if DM or friend names stay stylized, then restart Discord.", default: false },
  names:     { type: "switch", title: "Channel / role / server names", description: "Also threads, forum tags, events, group chats and voice channel statuses.", default: true },
  cached:    { type: "switch", title: "Fix saved messages", description: "Also convert messages Phoenix already stored on this PC when you open a channel.", default: true },
  debug:     { type: "switch", title: "Debug logging", default: false },
  preview: {
    type: "button",
    title: "Preview conversion",
    description: "Shows a sample converted with the current mode.",
    onPress() {
      phoenix.ui.toast(convertText("𝓗𝓮𝓵𝓵𝓸 Ｈｅｌｌｏ Ⓗⓔⓛⓛⓞ ᴴᵉˡˡᵒ ɧɛƖƖơ Привет Γειά שלום こんにちは"));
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

const STANDARD = new Map(), SCRIPT_OF = new Map(), ENTRY = new Map(), CHAR_INFO = new Map(), WORDS = new Map();
function remember(map, key, work) {
  let value = map.get(key);
  if (value === undefined) {
    if (map.size >= 5000) map.clear();
    value = work(key);
    map.set(key, value);
  }
  return value;
}

function standardChar(ch) {
  const cp = ch.codePointAt(0);
  if (KEEP.has(cp) || !isDecorative(cp)) return ch;
  const n = ch.normalize("NFKC");
  // keep superscript/subscript digits so x⁴ and H₂O keep their meaning
  if (cp >= 0x2070 && cp <= 0x209f && /^[0-9]$/.test(n)) return ch;
  if (SMALL_CAPS[n]) return SMALL_CAPS[n];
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
// Look-alike alphabets
//
// "Font generators" often don't change the font at all: they swap in letters
// from other alphabets that merely LOOK like English ones. Each row below is one
// such alphabet, listed a to z ("." = no letter). Character choices informed by
// common generators, including the FontVibe "unicode-text-styles" data
// (CC BY 4.0, https://fontvibe.ai/tools/fancy-font-generator).
//
// Many of these characters are also real letters in real languages, so a word is
// only converted when something shows it is decoration (see decodeLookalikes).
// ---------------------------------------------------------------------------

const AZ = "abcdefghijklmnopqrstuvwxyz";
// [row, 1 if the style is all capitals]
const ALPHABETS = [
  ["ą ც ƈ ɖ ɛ ʄ ɠ ɧ ı ʝ ƙ Ɩ ɱ ŋ ơ ℘ զ ཞ ʂ ɬ ų ۷ ῳ ҳ ყ ʑ"],
  ["α в ¢ ∂ є ƒ g н ι נ к ℓ м η σ ρ q я ѕ т υ ν ω χ у z"],
  ["ค ๒ ς ๔ є Ŧ ﻮ ђ เ ן к l ๓ ภ ๏ ק ợ г ร Շ ย ש ฬ א ץ չ"],
  ["ǟ ɮ ƈ ɖ ɛ ʄ ɢ ɦ ɨ ʝ ӄ ʟ ʍ ռ օ ք զ ʀ ֆ ȶ ʊ ʋ ա Ӽ ʏ ʐ"],
  ["ꪖ ᥇ ᥴ ᦔ ꫀ ᠻ ᧁ ꫝ ꠸ ꠹ ᛕ ꪶ ꪑ ꪀ ꪮ ρ ꪇ ᥅ ᦓ ꪻ ꪊ ꪜ ᭙ ᥊ ꪗ ɀ"],
  ["α Ⴆ ƈ ԃ ҽ ϝ ɠ ԋ ι ʝ ƙ ʅ ɱ ɳ σ ρ ϙ ɾ ʂ ƚ υ ʋ ɯ x ყ ȥ"],
  ["ą ҍ ç ժ ҽ ƒ ց հ ì ʝ ҟ Ӏ ʍ ղ օ ք զ ɾ ʂ է մ ѵ ա . վ Հ"],
  ["ɑ ʙ ƈ ɗ є ƒ ɠ ɦ ί ʝ ƙ ℓ ɱ ɳ ø ƥ ʠ ɾ ʂ ƭ µ ѵ ɯ ӿ ƴ ȥ"],
  ["ɑ ɓ ɔ ɗ ɘ ʄ ɠ ɦ ɨ ʝ ƙ ɭ ɱ ɲ ǿ ƥ ɋ ɼ ʂ ƭ ʉ ʋ ɰ χ ƴ ʐ"],
  ["α β ϲ δ ε φ γ η ι ϳ κ λ μ ν ο . φ ρ ς τ υ ν ω χ γ ζ"],
  ["å ß ¢ Ð ê £ g h ï j k l m ñ ð þ q r § † µ v w x ¥ z"],
  ["ⱥ ƀ ȼ đ ɇ f ǥ ħ ɨ ɉ ꝁ ł m n ø ᵽ ꝗ ɍ s ŧ ᵾ v w x ɏ ƶ"],
  ["₳ ฿ ₵ Đ Ɇ ₣ ₲ Ⱨ ł J ₭ Ⱡ ₥ ₦ Ø ₱ Q Ɽ ₴ ₮ Ʉ V ₩ Ӿ Ɏ Ⱬ", 1],
  ["Ⱥ ฿ ¢ Đ € ₣ ₲ Ħ i j ₭ £ ₼ ₦ Ø ₱ q ₹ $ ₮ Ʉ v ₩ x ¥ ⱬ", 1],
  ["Δ β Ć Đ € ₣ Ǥ Ħ Ɨ Ĵ Ҝ Ł Μ Ň Ø Ƥ Ω Ř Ş Ŧ Ữ V Ŵ Ж ¥ Ž", 1],
  ["Λ B ᄃ D Σ F G Ή I J K ᄂ M П Ө P Q Я Ƨ Ƭ Ц V Щ X Y Z", 1],
  ["ᗩ ᗷ ᑕ ᗪ ᗴ ᖴ ᘜ ᕼ I ᒍ K ᒪ ᗰ ᑎ O ᑭ ᑫ ᖇ ᔕ T ᑌ ᐯ ᗯ ᙭ Y ᘔ"],
  ["ᗩ ᗷ ᑕ ᗪ ᙓ ᖴ ᘜ ᕼ ᒎ ᒎ ᛕ ᒪ ᗰ ᑎ ᗝ ᑭ ᕴ ᖇ ᔕ ᕝ ᑌ ᐯ ᗯ ᙭ ᖻ ᔓ"],
  ["ᗩ ᕊ ᑕ ᗬ ᘿ ᖴ ᘜ ᕼ ᓰ ᒚ ᖽ ᒪ ᘻ ᘉ ᓍ ᕵ ᕴ ᖇ S ᖶ ᑘ ᐺ ᘺ ᘍ ᖻ ᗱ"],
  ["ꍏ ꌃ ꉓ ꀸ ꍟ ꎇ ꁅ ꃅ ꀤ ꀭ ꀘ ꒒ ꎭ ꈤ ꂦ ᖘ ꆰ ꋪ ꌗ ꓄ ꀎ ᐯ ꅏ ꊼ ꌩ ꁴ"],
  ["ꍏ ꌃ ꉓ ꀸ ꍟ ꎇ ꁸ ꃅ ꀤ ꀭ ꀘ ꒒ ꂵ ꈤ ꂦ ꉣ ꆰ ꋪ ꌗ ꓄ ꐇ ꀰ ꅐ ꊼ ꐟ ꁴ"],
  ["ꋬ ꃳ ꉔ ꒯ ꏂ ꊰ ꍌ ꁝ ꒐ ꒻ ꀘ ꒒ ꂵ ꋊ ꄲ ꉣ ꆰ ꋪ ꌚ ꓅ ꒤ ꒦ ꅐ ꋠ ꌦ ꁴ"],
  ["Ꮧ Ᏸ ፈ Ꮄ Ꮛ Ꭶ Ꮆ Ꮒ Ꭵ Ꮰ Ꮶ Ꮭ Ꮇ Ꮑ Ꭷ Ꭾ Ꭴ Ꮢ Ꮥ Ꮦ Ꮼ Ꮙ Ꮗ ጀ Ꭹ ፚ"],
  ["Ꭺ Ᏼ Ꮯ Ꭰ Ꭼ Ꮀ Ꮐ Ꮋ Ꮖ Ꭻ Ꮶ Ꮮ Ꮇ Ꮑ Ꮎ Ꮲ Ꭴ Ꮢ Ꮪ Ꭲ Ꮼ Ꮩ Ꮃ X Ꭹ Ꮓ"],
  ["ꓮ ꓐ ꓚ ꓓ ꓰ ꓝ ꓖ ꓧ ꓲ ꓙ ꓗ ꓡ ꓟ ꓠ ꓳ ꓑ . ꓣ ꓢ ꓔ ꓴ ꓦ ꓪ ꓫ ꓬ ꓜ"],
  ["卂 乃 匚 ᗪ 乇 千 Ꮆ 卄 丨 ﾌ Ҝ ㄥ 爪 几 ㄖ 卩 Ɋ 尺 丂 ㄒ ㄩ ᐯ 山 乂 ㄚ 乙"],
  ["卂 乃 匚 ᗪ 乇 千 Ꮆ 卄 工 ﾌ 长 ㄥ 爪 几 口 ㄗ Ɋ 尺 丂 丅 ㄩ ᐯ 山 乂 ㄚ 乙"],
  ["ﾑ 乃 c d 乇 ｷ g ん ﾉ ﾌ ズ ﾚ ﾶ 刀 o ｱ q 尺 丂 ｲ u √ w ﾒ ﾘ 乙"],
  ["ል ጌ ር ዕ ቿ ቻ ኗ ዘ ጎ ጋ ጕ ረ ጠ ክ ዐ የ ዒ ዪ ነ ፕ ሁ ሀ ሠ ሸ ሃ ጊ"],
  ["ᚨ ᛒ ᚲ ᛞ ᛖ ᚠ ᚷ ᚺ ᛁ ᛃ ᚲ ᛚ ᛗ ᚾ ᛟ ᛈ ᚲ ᚱ ᛊ ᛏ ᚢ ᚹ ᚹ . ᛁ ᛉ"],
  ["а . с ԁ е ғ . һ і ј . ӏ . . о р ԛ . ѕ . . . ԝ х ү ."],
];
// Single extras, and fixed answers where a character appears under two letters.
const EXTRA_LETTERS = { "ᚲ": "k", "ᚦ": "th", "ᛜ": "ng", "ᛋ": "s", "Ɩ": "l", "ı": "i", "ȷ": "j", "ɩ": "i", "ʋ": "v" };

// Characters in the rows above that no real language in our test set writes, so
// seeing one is by itself a sign of decoration. (Generated; see the tests.)
const STRONG = new Set("ʄɧʝɱʂɬῳʑℓɮɢɦʟʍʀȶʏʐɀϝʅɳϙɾƚɯʙʠɘɭǿɋɼɰϲϳɉꝁᵽꝗɍɏƶⱧⱠɎⱫⱬŴƧᗩᗷᗪᗴᖴᘜᕼᗰᖇᗯᘔᙓᗝᕴᖻᕊᗬᘿᒚᖽᘻᘉᓍᕵᖶᑘᘺᘍᗱᖘɊ");

const CJK_SIGNATURE = /[卂丂卄匚乇卩]/;
const CURRENCY = /[₳฿₵₣₲₭₥₦₱₴₮₩₹₼¢€£¥]/g;
const MATH_UNIT = "µμΩΔπΣλ";
const MATH_GREEK = "αβγδθλμπσωφΔΣΩ";

const SCRIPTS = ["Latin", "Greek", "Cyrillic", "Armenian", "Hebrew", "Arabic", "Thai", "Georgian",
  "Canadian_Aboriginal", "Cherokee", "Yi", "Lisu", "Ethiopic", "Runic", "Tai_Viet", "Tai_Le",
  "New_Tai_Lue", "Tibetan", "Mongolian", "Balinese", "Meetei_Mayek", "Syloti_Nagri", "Buginese",
  "Devanagari", "Bengali", "Hangul"].map((name) => [name, new RegExp("\\p{Script=" + name + "}", "u")]);
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}ー]/u;
// Alphabets so rarely typed that a short word made only of look-alikes is decoration.
const NICHE = new Set(["Canadian_Aboriginal", "Cherokee", "Yi", "Lisu", "Ethiopic", "Runic", "Tai_Viet", "Tai_Le", "New_Tai_Lue"]);

const scriptOf = (ch) => remember(SCRIPT_OF, ch, findScript);

function findScript(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x250) return cp === 0xb5 ? "Greek" : "Latin";
  if (CJK_RE.test(ch)) return "CJK";
  for (const [name, re] of SCRIPTS) if (re.test(ch)) return name;
  return "Other";
}

let lookalikes = null; // char -> [[rowIndex, latin], ...], built on first use
let wordPattern = null;

function buildLookalikes() {
  if (lookalikes) return;
  lookalikes = new Map();
  const add = (ch, row, latin) => {
    if (ch.codePointAt(0) < 0x80) return;
    const list = lookalikes.get(ch) || [];
    if (!list.some((e) => e[0] === row)) list.push([row, latin]);
    lookalikes.set(ch, list);
  };
  const variants = [];
  ALPHABETS.forEach(([row, caps], r) => {
    row.split(" ").forEach((ch, i) => {
      if (ch === "." || i >= 26) return;
      const hasCase = ch.toLowerCase() !== ch || ch.toUpperCase() !== ch;
      const latin = AZ[i];
      add(ch.normalize("NFC"), r, latin);
      if (hasCase) variants.push([ch, r, AZ[i]]);
    });
  });
  // the other case of a listed letter, unless it is listed in its own right
  const listed = new Set(lookalikes.keys());
  for (const [ch, r, a] of variants) {
    const up = ch.toUpperCase(), low = ch.toLowerCase();
    if (up !== ch && up.length === 1 && !listed.has(up)) add(up, r, ALPHABETS[r][1] ? a : a.toUpperCase());
    if (low !== ch && low.length === 1 && !listed.has(low)) add(low, r, a);
  }
  for (const [ch, latin] of Object.entries(EXTRA_LETTERS)) {
    const list = lookalikes.get(ch) || [];
    lookalikes.set(ch, [[-1, latin], ...list]);
  }
  // table characters that are not letters or digits (currency signs and such)
  let symbols = "";
  for (const ch of lookalikes.keys()) if (!/[\p{L}\p{M}\p{N}]/u.test(ch)) symbols += ch;
  wordPattern = new RegExp("(?:[\\p{L}\\p{M}\\p{N}]|[" + symbols.replace(/[\\\]\-^]/g, "\\$&") + "$])+", "gu");
}

const entryFor = (ch) => remember(ENTRY, ch, findEntry) || undefined;

function findEntry(ch) {
  let e = lookalikes.get(ch);
  if (e) return e;
  // an accented look-alike (ά, ɛ́) counts as its base letter
  const base = ch.normalize("NFD")[0];
  return (base !== ch && base.codePointAt(0) >= 0x80 && lookalikes.get(base)) || null;
}

// What one character is, as far as word analysis cares.
function describeChar(ch) {
  const info = { ascii: ch.codePointAt(0) < 0x80, letter: /\p{L}/u.test(ch), mapped: false, skip: false, plainBase: false, vowelSign: false, script: null, number: false };
  if (info.ascii) { info.letter = /[A-Za-z]/.test(ch); return info; }
  const entry = entryFor(ch);
  if (!entry && /[\p{Lm}\p{Script=Common}]/u.test(ch)) { info.skip = true; return info; }
  const marked = !lookalikes.has(ch) && /[\p{Script=Greek}\p{Script=Cyrillic}]/u.test(ch) && ch.normalize("NFD").length > 1;
  info.number = /\p{N}/u.test(ch);
  info.mapped = !marked && !!entry;
  if (info.letter && !info.mapped) info.plainBase = ch.normalize("NFD").codePointAt(0) < 0x80;
  if (info.letter || info.number) info.script = scriptOf(ch);
  info.vowelSign = !info.mapped && !info.letter && /\p{M}/u.test(ch) && !/\p{Script=Inherited}/u.test(ch);
  return info;
}

function readWord(word) {
  const w = { word, chars: Array.from(word.normalize("NFC")), mapped: [], unmapped: 0, accented: 0, scripts: new Set(), letters: 0, nonAscii: 0 };
  for (const ch of w.chars) {
    const c = remember(CHAR_INFO, ch, describeChar);
    if (c.ascii) { if (c.letter) { w.letters++; w.scripts.add("Latin"); } continue; }
    w.nonAscii++;
    if (c.skip) continue;
    if (c.mapped) {
      w.mapped.push(ch);
      if (c.letter) { w.letters++; w.scripts.add(c.script); }
      else if (c.number) w.scripts.add(c.script);
      continue;
    }
    if (c.letter) {
      w.letters++;
      if (c.plainBase) { w.accented++; w.scripts.add("Latin"); }
      else { w.unmapped++; w.scripts.add(c.script); }
    } else if (c.vowelSign) {
      w.unmapped++; // a vowel sign of a real script
    }
  }
  return w;
}

// A copy, because the caller notes where the word is and what it decided.
const analyseWord = (word) => ({ ...remember(WORDS, word, readWord) });

// Scripts whose writers often attach an English word directly, without a space.
const GLUED = new Set(["Thai", "Georgian", "Armenian", "Devanagari", "Bengali", "Hangul", "Arabic", "Hebrew", "CJK"]);

// How many times a word switches between English letters and other letters.
function boundaries(w) {
  let count = 0, last = null;
  for (const ch of w.chars) {
    if (!/\p{L}/u.test(ch)) continue;
    const plain = ch.codePointAt(0) < 0x80;
    if (last !== null && plain !== last) count++;
    last = plain;
  }
  return count;
}

// Is there something about this word itself that only decoration would do?
function isTriggered(w, realScripts) {
  if (!w.mapped.length || w.mapped.length < 2 * w.unmapped) return false;
  if (w.word[0] === "\u00b5") return false; // the micro sign: a unit or a product name
  const scripts = [...w.scripts];
  const ascii = w.letters - w.nonAscii;
  const signature = CJK_SIGNATURE.test(w.word);

  // alphabets mixed inside one word
  if (scripts.length >= 2) {
    const oneSymbol = w.mapped.length === 1 && w.nonAscii === 1 && (MATH_GREEK + MATH_UNIT).includes(w.mapped[0]) && w.letters <= 3; // µm, Δx
    const cjkWithEnglish = w.scripts.has("CJK") && scripts.length === 2 && w.scripts.has("Latin") && ascii === w.letters - w.mapped.length && !signature;
    const others = scripts.filter((name) => name !== "Latin");
    const glued = scripts.length === 2 && others.length === 1 && GLUED.has(others[0]) && w.accented === 0 &&
      w.mapped.every((ch) => scriptOf(ch) === others[0]) && boundaries(w) < 2;
    if (!oneSymbol && !cjkWithEnglish && !glued && !(w.letters === 2 && w.mapped.length === 1 && ascii === 1 && MATH_GREEK.includes(w.mapped[0]))) return true;
  }
  if (w.letters >= 2 && w.mapped.some((ch) => STRONG.has(ch))) return true;
  if (/\u03c2(?=\p{L})/u.test(w.word) && w.unmapped === 0) return true;
  if (w.unmapped === 0 && w.letters >= 2 && scripts.length === 1 && NICHE.has(scripts[0]) && !realScripts.has(scripts[0])) return true;
  if (signature && w.mapped.length >= 2 && w.unmapped === 0) return true;
  if (/[A-Za-z][\u3105-\u3129\u5342\u531a\u4e47\u5344\u4e02\u5369][A-Za-z]/.test(w.word)) return true;
  const coins = w.word.match(CURRENCY);
  if (coins && w.mapped.length >= 2 && w.letters >= 1 && w.unmapped === 0 && !/[0-9]/.test(w.word)) return true;
  return false;
}

// One Greek letter stands for two English ones in the "Greek" style.
function fixGreekStyle(latin, chars) {
  const out = Array.from(latin);
  chars.forEach((ch, i) => {
    if (ch === "\u03c1" && (out[i - 1] === "m" || out[i - 1] === "p")) out[i] = "p";
    if (ch === "\u03b3" && i === chars.length - 1 && i > 1) out[i] = "y";
    if (ch === "\u03c6" && chars[i + 1] === "\u03c5") out[i] = "q";
  });
  return out.join("");
}

function decodeLookalikes(text) {
  if (!/[^\x00-\x7f]/.test(text)) return text;
  buildLookalikes();
  if (/[\u02c8\u02cc\u02d0]/.test(text)) return text; // phonetic writing (stress marks)

  // Don't tidy up things shaped like web addresses: a disguised look-alike
  // domain should stay visibly odd.
  const domains = [];
  if (/\.[a-z]{2}/i.test(text)) for (const m of text.matchAll(/[^\s\/]+/g)) {
    const end = /^.+\.[a-z]{2,}(?!\p{L})/iu.exec(m[0]);
    if (end) domains.push([m.index, m.index + end[0].length]);
  }
  // the same for /phonetic/ and [phonetic] spellings
  for (const m of text.matchAll(/\/[^\/\n]{0,40}[\u0259\u00e6\u0283\u0292\u02a4\u02a7][^\/\n]{0,40}\/|\[[^\]\n]{0,40}[\u0259\u00e6\u0283\u0292\u02a4\u02a7][^\]\n]{0,40}\]/g)) domains.push([m.index, m.index + m[0].length]);
  const inDomain = (i) => domains.some(([a, b]) => i >= a && i < b);

  const words = [];
  for (const m of text.matchAll(wordPattern)) {
    if (!/[^\x00-\x7f]/.test(m[0]) || inDomain(m.index)) continue;
    const w = analyseWord(m[0]);
    w.index = m.index;
    words.push(w);
  }
  if (!words.length) return text;

  // Alphabets that also appear as genuine writing somewhere in this text.
  const realScripts = new Set();
  for (const w of words) if (w.unmapped > 0 && w.unmapped * 2 > w.mapped.length) for (const s of w.scripts) if (s !== "Latin") realScripts.add(s);

  for (const w of words) w.triggered = isTriggered(w, realScripts);
  const loose = words.filter((w) => w.chars.length === 1 && w.mapped.length === 1 && NICHE.has([...w.scripts][0]) && !realScripts.has([...w.scripts][0]));
  if (loose.length >= 4) for (const w of loose) w.triggered = true;
  const triggered = words.filter((w) => w.triggered);
  if (!triggered.length) return text;

  // Which alphabet is this text using? Settles characters that two rows share.
  const count = (list) => {
    const hits = new Map();
    for (const w of list) for (const ch of w.mapped) for (const [row] of entryFor(ch)) hits.set(row, (hits.get(row) || 0) + 1);
    return hits;
  };
  const styleHits = count(triggered);
  const allHits = count(words);
  const best = Math.max(...styleHits.values());
  const pick = (ch) => {
    let top = null, score = -1;
    for (const [row, latin] of entryFor(ch)) {
      const s = row < 0 ? Infinity : (styleHits.get(row) || 0) * 1000 + (allHits.get(row) || 0);
      if (s > score) { top = latin; score = s; }
    }
    return top;
  };

  for (const w of words) {
    if (w.triggered) continue;
    // The rest of a decorated text: "ơ" or "ɖơ" next to clearly decorated words.
    if (!w.mapped.length || w.unmapped || w.accented) continue;
    const latinOnly = w.mapped.every((ch) => scriptOf(ch) === "Latin");
    if (!latinOnly) {
      if ([...w.scripts].some((s) => realScripts.has(s))) continue;
      if (!w.mapped.every((ch) => entryFor(ch).some(([row]) => row < 0 || (styleHits.get(row) || 0) * 2 >= best))) continue;
    }
    if (w.mapped.some((ch) => MATH_UNIT.includes(ch)) && w.letters > w.mapped.length) continue;
    if (w.chars.length === 1) {
      const before = text.slice(Math.max(0, w.index - 20), w.index).trimEnd(), after = text.slice(w.index + w.word.length, w.index + w.word.length + 20).trimStart();
      const spaced = (w.index === 0 || /\s/.test(text[w.index - 1])) && (w.index + w.word.length >= text.length || /\s/.test(text[w.index + w.word.length]));
      if (!spaced) continue; // e.g. inside a kaomoji
      if (MATH_GREEK.includes(w.word) && (triggered.length < 2 || /[=+\-*\/<>^0-9]$/.test(before) || /^[=+\-*\/<>^0-9]/.test(after))) continue;
    }
    w.context = true;
  }

  const currency = triggered.some((w) => (w.word.match(CURRENCY) || []).length > 0 && w.mapped.length >= 2);
  const greekStyle = triggered.some((w) => /[\u03f2\u03c2\u03f3]/.test(w.word));
  let out = "", last = 0;
  for (const w of words) {
    if (!w.triggered && !w.context) continue;
    let latin = w.chars.map((ch) => (ch.codePointAt(0) >= 0x80 && entryFor(ch) ? pick(ch) : ch)).join("");
    if (currency && !/[0-9]/.test(w.word)) latin = latin.replace(/\$/g, "s");
    if (/[A-Z]/.test(w.word) && !/[a-z]/.test(w.word)) latin = latin.toUpperCase(); // keep ALL CAPS
    if (w.chars[0] === "\u148e" && /^.[aeou]/.test(latin)) latin = "j" + latin.slice(1);
    if (greekStyle) latin = fixGreekStyle(latin, w.chars);
    out += text.slice(last, w.index) + latin;
    last = w.index + w.word.length;
  }
  return out + text.slice(last);
}

// ---------------------------------------------------------------------------
// Other kinds of decoration
// ---------------------------------------------------------------------------

// Boxed, circled and bracketed letters that Unicode does not unfold by itself.
function decodeEnclosed(s) {
  if (!/[\u249c-\u24b5\[\u3010\u300e\u{1f110}-\u{1f1ff}]/u.test(s)) return s;
  // ⒜ and 🄐 are letters in brackets
  s = s.replace(/[\u249c-\u24b5]/g, (c) => AZ[c.charCodeAt(0) - 0x249c]);
  s = s.replace(/[\u{1f110}-\u{1f129}]/gu, (c) => AZ[c.codePointAt(0) - 0x1f110].toUpperCase());
  // 🅐 and 🅰: alone they are emoji (blood type, parking), in a run they spell
  s = s.replace(/(?:[\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}]\ufe0f?[ \u200b]*){2,}/gu, (run) =>
    run.replace(/([\u{1f150}-\u{1f189}])\ufe0f?/gu, (_, c) => AZ[(c.codePointAt(0) - 0x1f150) % 0x20].toUpperCase()).replace(/\u200b/g, ""));
  s = s.replace(/([\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}])\ufe0f?(?=\p{L})/gu, (_, c) => AZ[(c.codePointAt(0) - 0x1f150) % 0x20].toUpperCase());
  // 🇭 🇪 🇾 written apart (side by side they are flags)
  s = s.replace(/(?<![\u{1f1e6}-\u{1f1ff}])(?:[\u{1f1e6}-\u{1f1ff}](?:\u200b|\u200c| {1,3})){2,}[\u{1f1e6}-\u{1f1ff}](?![\u{1f1e6}-\u{1f1ff}])/gu, (run) =>
    run.replace(/[\u200b\u200c]| {2,}| /g, (gap) => (gap.length > 1 ? " " : "")).replace(/[\u{1f1e6}-\u{1f1ff}]/gu, (c) => AZ[c.codePointAt(0) - 0x1f1e6].toUpperCase()));
  s = s.replace(/[\u{1f1e6}-\u{1f1ff}]{3,}/gu, (run) =>
    Array.from(run).length % 2 ? run.replace(/[\u{1f1e6}-\u{1f1ff}]/gu, (c) => AZ[c.codePointAt(0) - 0x1f1e6].toUpperCase()) : run);
  // ［a］【b】 around every single letter
  s = s.replace(/(?<![A-Za-z0-9\]])(?:(?:\[[A-Za-z]\]|【[A-Za-z]】|『[A-Za-z]』)){3,}/g, (run) => run.replace(/[\[\]【】『』]/g, ""));
  return s;
}

// Fullwidth words with their punctuation and wide spaces: Ｈｉ！　ｔｈｅｒｅ
function decodeFullwidth(s) {
  return s.replace(/[\uff01-\uff5e\u3000]+/g, (run) => (/[\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/.test(run) ? run.normalize("NFKC") : run));
}

const FLIPPED = {
  "ɐ": "a", "q": "b", "ɔ": "c", "p": "d", "ǝ": "e", "ɟ": "f", "ƃ": "g", "ɓ": "g", "ɥ": "h", "ᴉ": "i", "ı": "i", "ɾ": "j", "ʞ": "k",
  "ן": "l", "ɯ": "m", "u": "n", "d": "p", "b": "q", "ɹ": "r", "ʇ": "t", "n": "u", "ʌ": "v", "ʍ": "w", "ʎ": "y",
  "∀": "A", "Ɔ": "C", "Ǝ": "E", "Ⅎ": "F", "פ": "G", "ſ": "J", "˥": "L", "Ԁ": "P", "ᴚ": "R", "⊥": "T", "∩": "U", "Λ": "V", "⅄": "Y", "W": "M", "M": "W",
  "¡": "!", "¿": "?", "˙": ".", "'": ",", ",": "'", "(": ")", ")": "(",
};
const FLIP_MARKS = /[ɐǝᴉɥɯɹʇʍʎƃɟʞ]/g;

// uʍop ǝpᴉsdn text is both flipped and written back to front.
function decodeUpsideDown(s) {
  const marks = s.match(FLIP_MARKS);
  if (!marks || /[ˈˌː]/.test(s)) return s; // phonetic writing
  const kinds = new Set(marks).size;
  if (!(kinds >= 4 || (kinds >= 2 && /[ǝᴉ]/.test(s)))) return s;
  return s.replace(/[A-Za-zɐǝᴉıɥɯɹʇʍʎƃɓɟʞɔɾʌן∀ƆǝƎℲפſ˥Ԁᴚ⊥∩Λ⅄ .,!?'"¡¿˙()_-]+/g, (run) => {
    const parts = run.split(/( +)/);
    const flipped = parts.map((p) => /[ɐǝᴉɥɯɹʇʍʎƃɟʞ]/.test(p));
    const first = flipped.indexOf(true);
    if (first < 0) return run;
    let start = first;
    let last = flipped.lastIndexOf(true);
    if (parts.every((p, i) => flipped[i] || /^[qpudbnosxzlHIOSXZ\u027e\u0254\u028c\u05df.,!?'\u00a1\u00bf\u02d9 _()-]*$/.test(p))) { start = 0; last = parts.length - 1; }
    const middle = Array.from(parts.slice(start, last + 1).join(""));
    if (new Set(middle.join("").match(FLIP_MARKS)).size < 2) return run;
    const text = middle.reverse().map((c) => FLIPPED[c] || c).join("");
    return parts.slice(0, start).join("") + text + parts.slice(last + 1).join("");
  });
}

const SPELLING_MARKS = /^[\u0300-\u0304\u0306-\u030c\u031b\u0323-\u0328\u032d\u032e\u0330\u0331]*$/;
const STRIKE = /[\u0332-\u0338\u033f\u035c-\u0362\u20d0-\u20f0]/;
const STRIKE_ALL = new RegExp(STRIKE.source, "g");

// Lines drawn through, under or around letters, zalgo, and hidden characters.
function cleanDecorations(s) {
  // marks borrowed from other alphabets as ornaments, and enclosing circles/boxes
  if (/[\u0f18\u0f19\u0f35\u0f37\u0f39\u0740-\u074a\u0488\u0489\u20dd-\u20e2\u20e4]/.test(s))
    s = s.replace(/([^\u0f00-\u0fff\u0700-\u074f\u0400-\u052f0-9#*\ufe0f])[\u0f18\u0f19\u0f35\u0f37\u0f39\u0740-\u074a\u0488\u0489\u20dd-\u20e2\u20e4]+/g, "$1");
  if (!/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\u00ad\u180e\u200b-\u200d\u2060\ufeff]/.test(s.normalize("NFD"))) return s;
  // invisible characters wedged between English letters
  s = s.replace(/([A-Za-z])[\u00ad\u180e\u200b\u200c\u200d\u2060\ufeff]+(?=[A-Za-z])/g, "$1");
  return s.replace(/(?:[A-Za-z0-9][\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff]*|[\u00c0-\u024f\u1e00-\u1eff][\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff]*)+/g, (word) => {
    if (!/[\u00c0-\u024f\u1e00-\u1eff\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff]/.test(word)) return word;
    const nfd = word.normalize("NFD");
    const clusters = nfd.match(/[^\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff][\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff]*/g) || [];
    if (clusters.every((c) => c.length === 1)) return word;
    const stacks = clusters.map((c) => c.slice(1));
    let out = nfd;
    // zalgo: piles of marks, or random ones that no alphabet combines
    const odd = stacks.filter((m) => m.length >= 4 || (m.length >= 2 && !SPELLING_MARKS.test(m))).length;
    if (odd >= 2 || stacks.some((m) => m.length >= 6)) out = out.replace(/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff]/g, "");
    else {
      // strike-through, slashes and underlines run along most of the word
      const struck = stacks.filter((m) => STRIKE.test(m)).length;
      if (struck && struck >= clusters.length * 0.6) out = out.replace(STRIKE_ALL, "");
      // the very same accent on every letter, consonants included, is an effect
      if (clusters.length >= 3 && clusters.filter((c) => !/^[aeiouy]/i.test(c)).length >= 2) {
        for (const mark of new Set(stacks[0])) if (stacks.every((m) => m.includes(mark))) out = out.split(mark).join("");
      }
    }
    return out === nfd ? word : out.normalize("NFC");
  });
}

// t✩h✩i✩s: one ornament between every letter
function joinSpacedOrnaments(s) {
  const gap = /([A-Za-z])([✩✧✦★☆⋆✿❀❁～➤♦·•♡♥♛☠♪♫❄✟⚡꙳]|\u{1f525}|\u{1f338})(?=[A-Za-z]\2[A-Za-z]\2[A-Za-z])/u;
  const m = gap.exec(s);
  if (!m) return s;
  const sep = m[2];
  const esc = sep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return s.replace(new RegExp("[A-Za-z]?(?:" + esc + " " + esc + "?|" + esc + "? " + esc + "|" + esc + ")(?=[A-Za-z])|" + esc + " " + esc, "gu"), (hit) => {
    const letter = /^[A-Za-z]/.test(hit) ? hit[0] : "";
    return letter + (hit.includes(" ") ? " " : "");
  });
}

// ---------------------------------------------------------------------------
// Core converter (protects code, URLs, mentions, custom emoji, timestamps)
// ---------------------------------------------------------------------------

const PROTECTED = /```[\s\S]*?```|`[^`\n]+`|https?:\/\/[^\s<>]+|<[@#:&!a][^>\s]*>|<a?:\w+:\d+>|<t:\d+(?::[a-zA-Z])?>/gi;
const cache = new Map();
const CACHE_MAX = 5000;

const SMALL_CAP_CHARS = new RegExp("[" + Object.keys(SMALL_CAPS).join("") + "]", "u");

// Small capitals are also real letters in some languages. Stylised words are
// made of them alone (plus the few letters that have no small capital).
function decodeSmallCaps(s) {
  if (!SMALL_CAP_CHARS.test(s)) return s;
  // a single small capital only counts when whole words are written that way
  const styledWords = (s.match(new RegExp(SMALL_CAP_CHARS.source + "{2,}", "u")) || []).length > 0;
  return s.replace(/[\p{L}\p{M}]+/gu, (word) => {
    if (!SMALL_CAP_CHARS.test(word)) return word;
    const styled = word.replace(/\u01eb(?=[\u1d1cu])/g, "q");
    const other = Array.from(styled).some((c) => !SMALL_CAPS[c] && /\p{Ll}/u.test(c) && !/[xsqf]/.test(c));
    if (other || (word.length === 1 && !styledWords)) return word;
    return Array.from(styled).map((c) => SMALL_CAPS[c] || c).join("");
  });
}

const RAISED = /[\u02b0-\u02b8\u02e1-\u02e3\u1d2c-\u1d6a\u1d9b-\u1dbf\u2070-\u209f\u2c7c\u2c7d]/;

function isMathSymbol(chars, i) {
  const ch = chars[i], before = chars[i - 1] || " ", after = chars[i + 1] || " ";
  if (/[\u2102\u210d\u2115\u2119\u211a\u211d\u2124\u2113]/.test(ch)) {
    // ℝ on its own is maths; next to other double-struck letters it is a font
    return !/\p{L}/u.test(before) && !/\p{L}/u.test(after) && !chars.some((c) => /[\u{1d538}-\u{1d56b}]/u.test(c));
  }
  if (!RAISED.test(ch) || /\s/.test(before) || RAISED.test(before) || RAISED.test(after)) return false;
  // eˣ, xⁿ, aₙ: one raised letter after a single symbol, not inside a word
  return !/\p{L}/u.test(after) && !(/\p{L}/u.test(before) && /\p{L}/u.test(chars[i - 2] || " "));
}

// Sunbird stops a hook after one second, and then the update can be lost. Each
// hook allows itself less: past `hurry` only the quick font conversion is done,
// past `deadline` the remaining text is left for the saved-message pass.
let hurry = Infinity, deadline = Infinity, ranShort = false;
function startClock() { const now = Date.now(); hurry = now + 400; deadline = now + 700; }
function stopClock() { hurry = deadline = Infinity; }

function convertPlain(s, quick) {
  s = decodeFullwidth(decodeEnclosed(s));
  let out = "";
  const phonetic = /[\u02c8\u02cc\u02d0]/.test(s);
  if (!phonetic && !quick) s = decodeSmallCaps(s);
  const chars = Array.from(s);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch.charCodeAt(0) < 0x2b0) { out += ch; continue; } // no styled letters below this
    out += isMathSymbol(chars, i) ? ch : remember(STANDARD, ch, standardChar);
  }
  if (!quick) out = limitCombining(joinSpacedOrnaments(cleanDecorations(out)));
  if (!quick && settings.lookalikes) {
    const plain = out;
    out = decodeLookalikes(decodeUpsideDown(out));
    // ornaments between letters can only be recognised once the letters are Latin
    if (out !== plain) out = joinSpacedOrnaments(cleanDecorations(out));
  }
  return isSuper() ? superConvert(out) : out;
}

const linkCount = (s) => (s.match(/https?:/gi) || []).length;

function convertText(text) {
  if (typeof text !== "string" || (!/[^\x00-\x7f]/.test(text) && !text.includes("]["))) return text;
  try {
    const key = (isSuper() ? "S" : "N") + (settings.lookalikes ? "L:" : ":") + text;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const now = Date.now();
    if (now > deadline) { ranShort = true; return text; }
    const quick = now > hurry;
    if (quick) ranShort = true;
    let result = "", last = 0, m;
    PROTECTED.lastIndex = 0;
    while ((m = PROTECTED.exec(text))) {
      result += convertPlain(text.slice(last, m.index), quick) + m[0];
      last = m.index + m[0].length;
    }
    result += convertPlain(text.slice(last), quick);
    // Sunbird throws away a whole rewrite that creates a new link (this plugin has
    // no "http" permission), so leave such a string as it was.
    if (linkCount(result) > linkCount(text)) result = text;
    if (quick) return result; // not the full treatment, so don't remember it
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
    if (Array.isArray(node.activities)) for (const a of node.activities) { // custom status and "playing ..." lines
      setStr(a, "state");
      if (a?.type !== 4) setStr(a, "details");
    }
  }
  if (settings.nameFonts && node.display_name_styles) node.display_name_styles = null;
  if (settings.usernames) { setStr(node.primary_guild, "tag"); setStr(node.clan, "tag"); } // server tags

  for (const key in node) {
    const child = node[key];
    if (child && typeof child === "object") convertPeople(child, me, depth + 1);
  }
}

// Bot messages: buttons, menus and text blocks. IDs and values are not touched.
function convertComponents(list, depth = 0) {
  if (!Array.isArray(list) || depth > 6) return;
  for (const c of list) {
    if (!c || typeof c !== "object") continue;
    setStr(c, "label"); setStr(c, "placeholder"); setStr(c, "content"); setStr(c, "description");
    if (Array.isArray(c.options)) for (const o of c.options) { setStr(o, "label"); setStr(o, "description"); }
    if (c.accessory) convertComponents([c.accessory], depth + 1);
    convertComponents(c.components, depth + 1);
  }
}

function convertBody(msg) {
  setStr(msg, "content");
  if (Array.isArray(msg.embeds)) {
    for (const e of msg.embeds) {
      if (!e) continue;
      setStr(e, "title"); setStr(e, "description");
      if (e.author) setStr(e.author, "name");
      if (e.footer) setStr(e.footer, "text");
      if (e.provider) setStr(e.provider, "name");
      if (Array.isArray(e.fields)) for (const f of e.fields) { setStr(f, "name"); setStr(f, "value"); }
    }
  }
  convertComponents(msg.components);
  if (Array.isArray(msg.sticker_items)) for (const st of msg.sticker_items) setStr(st, "name");
  if (msg.poll) {
    if (msg.poll.question) setStr(msg.poll.question, "text");
    if (Array.isArray(msg.poll.answers)) for (const a of msg.poll.answers) if (a?.poll_media) setStr(a.poll_media, "text");
  }
}

function convertMessage(msg, depth = 0) {
  if (!msg || typeof msg !== "object" || depth > 2) return;

  if (settings.messages) {
    convertBody(msg);
    if (Array.isArray(msg.message_snapshots)) for (const s of msg.message_snapshots) if (s?.message) convertBody(s.message);
  }

  convertPeople(msg.author);
  convertPeople(msg.member);
  convertPeople(msg.mentions);
  convertPeople(msg.interaction_metadata);
  convertPeople(msg.interaction?.user);
  convertChannel(msg.thread);

  if (msg.referenced_message) convertMessage(msg.referenced_message, depth + 1);
}

// Channels, threads, forum posts and group DMs.
function convertChannel(c) {
  if (!settings.names || !c || typeof c !== "object") return;
  setStr(c, "name"); setStr(c, "topic"); setStr(c, "status"); // status: voice channel status
  if (Array.isArray(c.available_tags)) for (const t of c.available_tags) setStr(t, "name");
}

function convertServerNames(g) {
  if (!settings.names || !g || typeof g !== "object") return;
  setStr(g, "name"); setStr(g.properties, "name");
  for (const list of [g.roles, g.channels, g.threads]) if (Array.isArray(list)) for (const c of list) setStr(c, "name");
}

function convertServer(g) {
  if (!settings.names || !g || typeof g !== "object") return;
  setStr(g, "name"); setStr(g, "description");
  setStr(g.properties, "name"); setStr(g.properties, "description");
  for (const list of [g.channels, g.threads]) if (Array.isArray(list)) for (const c of list) convertChannel(c);
  if (Array.isArray(g.roles)) for (const r of g.roles) setStr(r, "name");
}

function convertEvent(e) {
  if (!settings.names || !e || typeof e !== "object") return;
  setStr(e, "name"); setStr(e, "description"); setStr(e, "topic");
  setStr(e.entity_metadata, "location");
}

function onMessage(msg) {
  if (!settings.enabled) return;
  startClock();
  try { convertMessage(msg); } catch (err) { phoenix.log.warn("[Fontremover] message hook failed:", String(err)); }
  stopClock();
  // returning nothing passes the mutated payload to Phoenix
}

// Runs a converter on a payload, never letting an error reach Discord.
function guard(label, convert) {
  return (payload) => {
    if (!settings.enabled || !payload) return;
    startClock();
    try { convert(payload); } catch (err) { phoenix.log.warn("[Fontremover] " + label + " hook failed:", String(err)); }
    stopClock();
  };
}

const onGuild = guard("server", (g) => {
  convertServerNames(g);
  convertPeople(g);
  convertServer(g); // topics and descriptions
  if (Array.isArray(g.guild_scheduled_events)) g.guild_scheduled_events.forEach(convertEvent);
  if (Array.isArray(g.stage_instances)) g.stage_instances.forEach(convertEvent);
});
const onChannel = guard("channel", (c) => { convertChannel(c); convertPeople(c); });
const onThreads = guard("thread list", (p) => { if (Array.isArray(p.threads)) p.threads.forEach(convertChannel); convertPeople(p); });
const onRole = guard("role", (p) => { if (settings.names) setStr(p.role, "name"); });
const onServerUpdate = guard("server update", convertServer);
const onServerEvent = guard("event", convertEvent);
const onVoiceStatus = guard("voice status", (p) => { if (settings.names) setStr(p, "status"); });

// Member list, member updates, statuses, friends.
function onPeople(payload) {
  if (!settings.enabled) return;
  startClock();
  try { convertPeople(payload); } catch (err) { phoenix.log.warn("[Fontremover] people hook failed:", String(err)); }
  stopClock();
}

// The data Discord loads while connecting. "user" (your own account) is not touched.
function onReady(ready) {
  if (!settings.enabled || !ready) return;
  const me = ready.user?.id || myId();
  startClock();
  try {
    for (const key of ["users", "relationships", "private_channels", "guilds", "merged_members"]) convertPeople(ready[key], me);
    if (Array.isArray(ready.guilds)) ready.guilds.forEach(convertServer);
    if (Array.isArray(ready.private_channels)) ready.private_channels.forEach(convertChannel);
  } catch (err) {
    phoenix.log.warn("[Fontremover] startup hook failed:", String(err));
  }
  stopClock();
}

// Profile popouts, friend list, DM list.
function onProfileResponse(res) {
  if (!settings.enabled || res.status < 200 || res.status >= 300) return;
  startClock();
  try {
    const data = res.json();
    if (!data) return;
    const before = JSON.stringify(data);
    convertPeople(data);
    if (Array.isArray(data) && res.path.includes("/users/@me/channels")) data.forEach(convertChannel); // group DM names
    if (JSON.stringify(data) === before) return;
    dbg("converted profile data", res.path.split("?")[0]);
    return { body: data };
  } catch (err) {
    phoenix.log.warn("[Fontremover] profile hook failed:", String(err));
  } finally {
    stopClock();
  }
}

// Channel lists, forum posts, invites and server welcome screens.
function walkPlaces(data) {
  if (Array.isArray(data)) { data.forEach(convertChannel); return; } // channels or roles
  if (Array.isArray(data.threads)) data.threads.forEach(convertChannel);
  else if (data.threads) for (const t of Object.values(data.threads)) { convertMessage(t?.first_message); convertPeople(t?.owner); }
  if (Array.isArray(data.first_messages)) for (const m of data.first_messages) convertMessage(m);
  if (settings.names) { // invites
    setStr(data.guild, "name"); setStr(data.guild, "description"); setStr(data.channel, "name"); setStr(data.profile, "name");
  }
  convertPeople(data.inviter);
  convertPeople(data.members);
  if (!settings.names) return;
  setStr(data, "description");
  for (const list of [data.prompts, data.welcome_channels]) { // onboarding and welcome screen
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      setStr(item, "title"); setStr(item, "description");
      if (Array.isArray(item?.options)) for (const o of item.options) { setStr(o, "title"); setStr(o, "description"); }
    }
  }
}

function onPlacesResponse(res) {
  if (!settings.enabled || res.status < 200 || res.status >= 300) return;
  startClock();
  try {
    const data = res.json();
    if (!data) return;
    const before = JSON.stringify(data);
    walkPlaces(data);
    if (JSON.stringify(data) === before) return;
    dbg("converted list", res.path.split("?")[0]);
    return { body: data };
  } catch (err) {
    phoenix.log.warn("[Fontremover] list hook failed:", String(err));
  } finally {
    stopClock();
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
  startClock();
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
  } finally {
    stopClock();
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
  let fixed = 0, since = Date.now();
  for (const row of rows) {
    if (Date.now() - since > 150) {
      await phoenix.sleep(10);
      if (!running) return;
      since = Date.now();
    }
    stopClock();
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
        if (key !== seen || ranShort) { // again if a big update was cut short
          seen = key;
          ranShort = false;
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
// Hooks (all removed automatically on unload)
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
const EVENTS = [
  [onPeople, "guildMemberAdd guildMemberUpdate guildMembersChunk guildMemberListUpdate presenceUpdate presencesReplace relationshipAdd threadMembersUpdate messageReactionAdd typingStart voiceStateUpdate channelRecipientAdd"],
  [onChannel, "channelCreate channelUpdate threadCreate threadUpdate"],
  [onThreads, "threadListSync"],
  [onRole, "guildRoleCreate guildRoleUpdate"],
  [onServerUpdate, "guildUpdate"],
  [onServerEvent, "guildScheduledEventCreate guildScheduledEventUpdate stageInstanceCreate stageInstanceUpdate"],
  [onVoiceStatus, "voiceChannelStatusUpdate"],
];
for (const [hook, names] of EVENTS) for (const name of names.split(" ")) hookIfPresent(name, hook);

const restRemovers = [
  phoenix.discord.onResponse({ pathIncludes: "/messages" }, onResponse),
  phoenix.discord.onResponse({ pathPrefix: "/channels/", pathSuffix: "/pins" }, onResponse),
  phoenix.discord.onResponse({ pathSuffix: "/users/@me/mentions" }, onResponse),
  phoenix.discord.onResponse({ pathPrefix: "/users/", pathSuffix: "/profile" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathSuffix: "/users/@me/relationships" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathSuffix: "/users/@me/channels" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathIncludes: "/reactions/" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathPrefix: "/guilds/", pathIncludes: "/members" }, onProfileResponse),
  phoenix.discord.onResponse({ method: "GET", pathIncludes: "/threads" }, onPlacesResponse),
  phoenix.discord.onResponse({ method: "POST", pathSuffix: "/post-data" }, onPlacesResponse),
  phoenix.discord.onResponse({ method: "GET", pathPrefix: "/invites/" }, onPlacesResponse),
  ...["/channels", "/roles", "/onboarding", "/welcome-screen"].map((end) =>
    phoenix.discord.onResponse({ method: "GET", pathPrefix: "/guilds/", pathSuffix: end }, onPlacesResponse)),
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
