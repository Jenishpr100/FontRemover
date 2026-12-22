use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use fancy_regex::Regex as Fancy;
use regex::Regex;
use unicode_general_category::{GeneralCategory as Gc, get_general_category as gc};
use unicode_normalization::UnicodeNormalization;
use unicode_script::{Script, UnicodeScript};

use crate::tables::*;

macro_rules! re {
    ($n:ident, $p:expr) => {
        static $n: LazyLock<Regex> = LazyLock::new(|| Regex::new($p).expect("regex"));
    };
}
macro_rules! fre {
    ($n:ident, $p:expr) => {
        static $n: LazyLock<Fancy> = LazyLock::new(|| Fancy::new($p).expect("regex"));
    };
}

fn is_letter(c: char) -> bool {
    matches!(gc(c), Gc::UppercaseLetter | Gc::LowercaseLetter | Gc::TitlecaseLetter | Gc::ModifierLetter | Gc::OtherLetter)
}
fn is_mark(c: char) -> bool {
    matches!(gc(c), Gc::NonspacingMark | Gc::SpacingMark | Gc::EnclosingMark)
}
fn is_number(c: char) -> bool {
    matches!(gc(c), Gc::DecimalNumber | Gc::LetterNumber | Gc::OtherNumber)
}
fn nfc(s: &str) -> String { s.nfc().collect() }
fn nfd(s: &str) -> String { s.nfd().collect() }
fn nfkc(s: &str) -> String { s.nfkc().collect() }

/// `fancy_regex` replace with a callback that sees the captures.
fn fsub(re: &Fancy, s: &str, f: impl Fn(&fancy_regex::Captures) -> String) -> String {
    let mut out = String::new();
    let mut last = 0;
    for c in re.captures_iter(s) {
        let Ok(c) = c else { break };
        let m = c.get(0).expect("match");
        out.push_str(&s[last..m.start()]);
        out.push_str(&f(&c));
        last = m.end();
    }
    out.push_str(&s[last..]);
    out
}

fn letter_at(n: u32) -> char { AZ[(n % 26) as usize] as char }

// ---------------- standard mode ----------------

fn is_decorative(cp: u32) -> bool {
    matches!(cp, 0x1d400..=0x1d7ff | 0xff01..=0xff5e | 0x2460..=0x24ff | 0x1f130..=0x1f189 | 0x1d2c..=0x1d6a
        | 0x2070..=0x209f | 0x2100..=0x214f | 0x2b0..=0x2b8 | 0x2e1..=0x2e3 | 0x1d9b..=0x1dbf | 0x2c7c..=0x2c7d)
}

fn standard_char(ch: char, out: &mut String) {
    let cp = ch as u32;
    if matches!(cp, 0x2122 | 0x2120 | 0x2116 | 0x2117) || !is_decorative(cp) {
        return out.push(ch);
    }
    let n = nfkc(ch.encode_utf8(&mut [0; 4]));
    let digit = n.len() == 1 && n.as_bytes()[0].is_ascii_digit();
    if (0x2070..=0x209f).contains(&cp) && digit {
        return out.push(ch);
    }
    let mut it = n.chars();
    if let (Some(c), None) = (it.next(), it.next())
        && let Some(s) = small_cap(c)
    {
        return out.push(s);
    }
    if !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric()) {
        out.push_str(&n);
    } else {
        out.push(ch);
    }
}

re!(COMBINING3, r"([^\u0300-\u036f])([\u0300-\u036f]{3,})");
fn limit_combining(s: &str) -> String {
    COMBINING3
        .replace_all(s, |c: &regex::Captures| format!("{}{}", &c[1], c[2].chars().take(2).collect::<String>()))
        .into_owned()
}

// ---------------- super mode ----------------

fn to_hira(c: char) -> char {
    let cp = c as u32;
    if (0x30a1..=0x30f6).contains(&cp) { char::from_u32(cp - 0x60).unwrap_or(c) } else { c }
}

/// Returns how many characters were used.
fn kana_step(chars: &[char], i: usize, out: &mut String) -> Option<usize> {
    let c = to_hira(chars[i]);
    if chars[i] == 'ー' {
        if let Some(v) = out.chars().last().filter(|c| "aiueo".contains(*c)) {
            out.push(v);
        }
        return Some(1);
    }
    let next = chars.get(i + 1).map(|&n| to_hira(n));
    if c == 'っ' {
        if let Some(n) = next.and_then(kana) {
            out.push(if n == "chi" { 't' } else { n.chars().next().unwrap_or('t') });
        }
        return Some(1);
    }
    let r = kana(c)?;
    let small = match next {
        Some('ゃ') => Some('a'),
        Some('ゅ') => Some('u'),
        Some('ょ') => Some('o'),
        _ => None,
    };
    if let Some(v) = small
        && r.ends_with('i')
    {
        out.push_str(&r[..r.len() - 1]);
        if !matches!(r, "chi" | "shi" | "ji") {
            out.push('y');
        }
        out.push(v);
        return Some(2);
    }
    out.push_str(r);
    Some(1)
}

fn super_convert(s: &str) -> String {
    let chars: Vec<char> = s.nfc().collect();
    let mut out = String::new();
    let mut converted = false;
    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        let cp = ch as u32;
        let low: String = ch.to_lowercase().collect();
        let upper = low.chars().ne(std::iter::once(ch));
        let lower = if low.chars().count() == 1 { low.chars().next() } else { None };
        i += 1;
        if (0x0591..=0x05c7).contains(&cp) || (0x064b..=0x065f).contains(&cp) {
            continue;
        }
        if (0x0300..=0x036f).contains(&cp) && converted {
            continue;
        }
        converted = true;
        let cap = |r: &str, out: &mut String| {
            let mut it = r.chars();
            match it.next() {
                Some(f) if upper => {
                    out.extend(f.to_uppercase());
                    out.push_str(it.as_str());
                }
                _ => out.push_str(r),
            }
        };
        if let Some(r) = lower.and_then(cyrillic) {
            cap(r, &mut out);
            continue;
        }
        let base: String = low.nfd().filter(|c| !('\u{300}'..='\u{36f}').contains(c)).collect();
        let mut it = base.chars();
        if let (Some(b), None) = (it.next(), it.next())
            && let Some(r) = greek(b)
        {
            cap(r, &mut out);
            continue;
        }
        if let Some(r) = hebrew(ch).or_else(|| arabic(ch)) {
            out.push_str(r);
            continue;
        }
        if ((0x3041..=0x3096).contains(&cp) || (0x30a1..=0x30f6).contains(&cp) || ch == 'ー')
            && let Some(n) = kana_step(&chars, i - 1, &mut out)
        {
            i += n - 1;
            continue;
        }
        converted = false;
        out.push(ch);
    }
    out
}

// ---------------- look-alikes ----------------

type Entry = Vec<(i32, String)>;

struct Looks {
    map: HashMap<char, Entry>,
    words: Regex,
}

static LOOKS: LazyLock<Looks> = LazyLock::new(|| {
    let mut map: HashMap<char, Entry> = HashMap::new();
    let mut order: Vec<char> = Vec::new();
    let mut add = |map: &mut HashMap<char, Entry>, ch: char, row: i32, latin: String| {
        if (ch as u32) < 0x80 {
            return;
        }
        let list = map.entry(ch).or_insert_with(|| {
            order.push(ch);
            Vec::new()
        });
        if !list.iter().any(|e| e.0 == row) {
            list.push((row, latin));
        }
    };
    let mut variants = Vec::new();
    for (r, (row, _)) in ALPHABETS.iter().enumerate() {
        for (i, s) in row.split(' ').enumerate().take(26) {
            if s == "." {
                continue;
            }
            let latin = (AZ[i] as char).to_string();
            let composed = nfc(s);
            if let Some(c) = composed.chars().next() {
                add(&mut map, c, r as i32, latin.clone());
            }
            variants.push((s.chars().next().unwrap_or('.'), r, latin));
        }
    }
    let listed: HashSet<char> = map.keys().copied().collect();
    let one = |mut it: Box<dyn Iterator<Item = char>>| match (it.next(), it.next()) {
        (Some(c), None) if (c as u32) < 0x10000 => Some(c),
        _ => None,
    };
    for (ch, r, a) in variants {
        if let Some(up) = one(Box::new(ch.to_uppercase()))
            && up != ch
            && !listed.contains(&up)
        {
            let latin = if ALPHABETS[r].1 { a.clone() } else { a.to_uppercase() };
            add(&mut map, up, r as i32, latin);
        }
        if let Some(low) = one(Box::new(ch.to_lowercase()))
            && low != ch
            && !listed.contains(&low)
        {
            add(&mut map, low, r as i32, a.clone());
        }
    }
    for &(ch, latin) in EXTRA_LETTERS {
        let list = map.entry(ch).or_insert_with(|| {
            order.push(ch);
            Vec::new()
        });
        list.insert(0, (-1, latin.to_string()));
    }
    let symbols: String = order.iter().filter(|&&c| !(is_letter(c) || is_mark(c) || is_number(c))).collect();
    let words = Regex::new(&format!(r"(?:[\p{{L}}\p{{M}}\p{{N}}]|[{}$])+", regex::escape(&symbols))).expect("word regex");
    Looks { map, words }
});

fn entry_for(ch: char) -> Option<&'static Entry> {
    if let Some(e) = LOOKS.map.get(&ch) {
        return Some(e);
    }
    let base = nfd(ch.encode_utf8(&mut [0; 4])).chars().next()?;
    if base != ch && base as u32 >= 0x80 { LOOKS.map.get(&base) } else { None }
}

fn script_of(ch: char) -> &'static str {
    let cp = ch as u32;
    if cp < 0x250 {
        return if cp == 0xb5 { "Greek" } else { "Latin" };
    }
    use Script as S;
    match ch.script() {
        _ if ch == 'ー' => "CJK",
        S::Han | S::Hiragana | S::Katakana | S::Bopomofo => "CJK",
        S::Latin => "Latin", S::Greek => "Greek", S::Cyrillic => "Cyrillic", S::Armenian => "Armenian",
        S::Hebrew => "Hebrew", S::Arabic => "Arabic", S::Thai => "Thai", S::Georgian => "Georgian",
        S::Canadian_Aboriginal => "Canadian_Aboriginal", S::Cherokee => "Cherokee", S::Yi => "Yi", S::Lisu => "Lisu",
        S::Ethiopic => "Ethiopic", S::Runic => "Runic", S::Tai_Viet => "Tai_Viet", S::Tai_Le => "Tai_Le",
        S::New_Tai_Lue => "New_Tai_Lue", S::Tibetan => "Tibetan", S::Mongolian => "Mongolian",
        S::Balinese => "Balinese", S::Meetei_Mayek => "Meetei_Mayek", S::Syloti_Nagri => "Syloti_Nagri",
        S::Buginese => "Buginese", S::Devanagari => "Devanagari", S::Bengali => "Bengali", S::Hangul => "Hangul",
        _ => "Other",
    }
}

const NICHE: &[&str] = &["Canadian_Aboriginal", "Cherokee", "Yi", "Lisu", "Ethiopic", "Runic", "Tai_Viet", "Tai_Le", "New_Tai_Lue"];
const GLUED: &[&str] = &["Thai", "Georgian", "Armenian", "Devanagari", "Bengali", "Hangul", "Arabic", "Hebrew", "CJK"];
const MATH_UNIT: &str = "µμΩΔπΣλ";
const MATH_GREEK: &str = "αβγδθλμπσωφΔΣΩ";

#[derive(Default)]
struct Word<'a> {
    word: &'a str,
    index: usize,
    chars: Vec<char>,
    mapped: Vec<char>,
    unmapped: usize,
    accented: usize,
    scripts: Vec<&'static str>,
    letters: i64,
    non_ascii: i64,
    triggered: bool,
    context: bool,
}

impl Word<'_> {
    fn script(&mut self, s: &'static str) {
        if !self.scripts.contains(&s) {
            self.scripts.push(s);
        }
    }
}

fn read_word(word: &str, index: usize) -> Word<'_> {
    let mut w = Word { word, index, chars: word.nfc().collect(), ..Word::default() };
    for ch in w.chars.clone() {
        if ch.is_ascii() {
            if ch.is_ascii_alphabetic() {
                w.letters += 1;
                w.script("Latin");
            }
            continue;
        }
        w.non_ascii += 1;
        let letter = is_letter(ch);
        let entry = entry_for(ch);
        if entry.is_none() && (gc(ch) == Gc::ModifierLetter || ch.script() == Script::Common) {
            continue;
        }
        let decomposed = nfd(ch.encode_utf8(&mut [0; 4]));
        let marked = !LOOKS.map.contains_key(&ch)
            && matches!(ch.script(), Script::Greek | Script::Cyrillic)
            && decomposed.chars().count() > 1;
        let mapped = !marked && entry.is_some();
        let number = is_number(ch);
        if mapped {
            w.mapped.push(ch);
            if letter {
                w.letters += 1;
                w.script(script_of(ch));
            } else if number {
                w.script(script_of(ch));
            }
        } else if letter {
            w.letters += 1;
            if decomposed.chars().next().is_some_and(|c| c.is_ascii()) {
                w.accented += 1;
                w.script("Latin");
            } else {
                w.unmapped += 1;
                w.script(script_of(ch));
            }
        } else if is_mark(ch) && ch.script() != Script::Inherited {
            w.unmapped += 1;
        }
    }
    w
}

fn boundaries(w: &Word) -> usize {
    let plain: Vec<bool> = w.chars.iter().filter(|&&c| is_letter(c)).map(char::is_ascii).collect();
    plain.windows(2).filter(|p| p[0] != p[1]).count()
}

fn currency_count(s: &str) -> usize { s.chars().filter(|&c| "₳฿₵₣₲₭₥₦₱₴₮₩₹₼¢€£¥".contains(c)).count() }

re!(CJK_SIGNATURE, "[卂丂卄匚乇卩]");
re!(CJK_WEDGE, r"[A-Za-z][\u3105-\u3129\u5342\u531a\u4e47\u5344\u4e02\u5369][A-Za-z]");
fre!(SIGMA, r"\u03c2(?=\p{L})");

fn is_triggered(w: &Word, real: &HashSet<&str>) -> bool {
    if w.mapped.is_empty() || w.mapped.len() < 2 * w.unmapped || w.word.starts_with('\u{b5}') {
        return false;
    }
    let ascii = w.letters - w.non_ascii;
    let signature = CJK_SIGNATURE.is_match(w.word);
    let mapped = w.mapped.len() as i64;
    if w.scripts.len() >= 2 {
        let first = w.mapped[0];
        let one_symbol = mapped == 1 && w.non_ascii == 1 && (MATH_GREEK.contains(first) || MATH_UNIT.contains(first)) && w.letters <= 3;
        let cjk_english = w.scripts.contains(&"CJK") && w.scripts.len() == 2 && w.scripts.contains(&"Latin")
            && ascii == w.letters - mapped && !signature;
        let others: Vec<_> = w.scripts.iter().filter(|&&s| s != "Latin").collect();
        let glued = w.scripts.len() == 2 && others.len() == 1 && GLUED.contains(others[0]) && w.accented == 0
            && w.mapped.iter().all(|&c| script_of(c) == *others[0]) && boundaries(w) < 2;
        let math = w.letters == 2 && mapped == 1 && ascii == 1 && MATH_GREEK.contains(first);
        if !one_symbol && !cjk_english && !glued && !math {
            return true;
        }
    }
    if w.letters >= 2 && w.mapped.iter().any(|&c| STRONG.contains(c)) {
        return true;
    }
    if w.unmapped == 0 && SIGMA.is_match(w.word).unwrap_or(false) {
        return true;
    }
    if w.unmapped == 0 && w.letters >= 2 && w.scripts.len() == 1 && NICHE.contains(&w.scripts[0]) && !real.contains(w.scripts[0]) {
        return true;
    }
    if signature && mapped >= 2 && w.unmapped == 0 {
        return true;
    }
    if CJK_WEDGE.is_match(w.word) {
        return true;
    }
    currency_count(w.word) > 0 && mapped >= 2 && w.letters >= 1 && w.unmapped == 0 && !w.word.bytes().any(|b| b.is_ascii_digit())
}

fn fix_greek_style(latin: &str, chars: &[char]) -> String {
    let mut out: Vec<char> = latin.chars().collect();
    for (i, &ch) in chars.iter().enumerate() {
        if i >= out.len() {
            break;
        }
        if ch == 'ρ' && i > 0 && (out[i - 1] == 'm' || out[i - 1] == 'p') {
            out[i] = 'p';
        }
        if ch == 'γ' && i == chars.len() - 1 && i > 1 {
            out[i] = 'y';
        }
        if ch == 'φ' && chars.get(i + 1) == Some(&'υ') {
            out[i] = 'q';
        }
    }
    out.into_iter().collect()
}

re!(HAS_TLD, r"(?i)\.[a-z]{2}");
re!(SEGMENT, r"[^\s/]+");
fre!(DOMAIN, r"(?i)^.+\.[a-z]{2,}(?!\p{L})");
re!(IPA, r"/[^/\n]{0,40}[\u0259\u00e6\u0283\u0292\u02a4\u02a7][^/\n]{0,40}/|\[[^\]\n]{0,40}[\u0259\u00e6\u0283\u0292\u02a4\u02a7][^\]\n]{0,40}\]");

fn phonetic(s: &str) -> bool { s.contains(['\u{2c8}', '\u{2cc}', '\u{2d0}']) }
fn math_edge(c: char) -> bool { "=+-*/<>^".contains(c) || c.is_ascii_digit() }

fn decode_lookalikes(text: &str) -> String {
    if text.is_ascii() || phonetic(text) {
        return text.to_string();
    }
    let mut domains = Vec::new();
    if HAS_TLD.is_match(text) {
        for m in SEGMENT.find_iter(text) {
            if let Ok(Some(end)) = DOMAIN.find(m.as_str()) {
                domains.push((m.start(), m.start() + end.end()));
            }
        }
    }
    domains.extend(IPA.find_iter(text).map(|m| (m.start(), m.end())));

    let mut words: Vec<Word> = LOOKS
        .words
        .find_iter(text)
        .filter(|m| !m.as_str().is_ascii() && !domains.iter().any(|&(a, b)| m.start() >= a && m.start() < b))
        .map(|m| read_word(m.as_str(), m.start()))
        .collect();
    if words.is_empty() {
        return text.to_string();
    }
    let mut real: HashSet<&str> = HashSet::new();
    for w in &words {
        if w.unmapped > 0 && w.unmapped * 2 > w.mapped.len() {
            real.extend(w.scripts.iter().filter(|&&s| s != "Latin"));
        }
    }
    for w in &mut words {
        w.triggered = is_triggered(w, &real);
    }
    let loose = |w: &Word| {
        w.chars.len() == 1 && w.mapped.len() == 1 && w.scripts.first().is_some_and(|s| NICHE.contains(s) && !real.contains(s))
    };
    if words.iter().filter(|w| loose(w)).count() >= 4 {
        for w in &mut words {
            if loose(w) {
                w.triggered = true;
            }
        }
    }
    let triggered = words.iter().filter(|w| w.triggered).count();
    if triggered == 0 {
        return text.to_string();
    }
    let count = |only: bool| {
        let mut hits: HashMap<i32, i64> = HashMap::new();
        for w in words.iter().filter(|w| !only || w.triggered) {
            for &ch in &w.mapped {
                for (row, _) in entry_for(ch).into_iter().flatten() {
                    *hits.entry(*row).or_default() += 1;
                }
            }
        }
        hits
    };
    let style = count(true);
    let all = count(false);
    let best = style.values().copied().max().unwrap_or(0);
    let pick = |ch: char| -> Option<&'static str> {
        let (mut top, mut score) = (None, -1);
        for (row, latin) in entry_for(ch).into_iter().flatten() {
            let s = if *row < 0 { i64::MAX } else { style.get(row).unwrap_or(&0) * 1000 + all.get(row).unwrap_or(&0) };
            if s > score {
                top = Some(latin.as_str());
                score = s;
            }
        }
        top
    };

    for w in &mut words {
        if w.triggered || w.mapped.is_empty() || w.unmapped > 0 || w.accented > 0 {
            continue;
        }
        if !w.mapped.iter().all(|&c| script_of(c) == "Latin") {
            if w.scripts.iter().any(|s| real.contains(s)) {
                continue;
            }
            let fits = w.mapped.iter().all(|&c| {
                entry_for(c).into_iter().flatten().any(|(row, _)| *row < 0 || style.get(row).unwrap_or(&0) * 2 >= best)
            });
            if !fits {
                continue;
            }
        }
        if w.mapped.iter().any(|&c| MATH_UNIT.contains(c)) && w.letters > w.mapped.len() as i64 {
            continue;
        }
        if w.chars.len() == 1 {
            let head = &text[..w.index];
            let tail = &text[w.index + w.word.len()..];
            let spaced = head.chars().next_back().is_none_or(char::is_whitespace) && tail.chars().next().is_none_or(char::is_whitespace);
            if !spaced {
                continue;
            }
            let math = w.word.chars().count() == 1 && w.word.chars().all(|c| MATH_GREEK.contains(c));
            if math && (triggered < 2 || head.trim_end().chars().next_back().is_some_and(math_edge)
                || tail.trim_start().chars().next().is_some_and(math_edge))
            {
                continue;
            }
        }
        w.context = true;
    }

    let currency = words.iter().any(|w| w.triggered && currency_count(w.word) > 0 && w.mapped.len() >= 2);
    let greek_style = words.iter().any(|w| w.triggered && w.word.contains(['\u{3f2}', '\u{3c2}', '\u{3f3}']));
    let mut out = String::new();
    let mut last = 0;
    for w in words.iter().filter(|w| w.triggered || w.context) {
        let mut latin = String::new();
        for &ch in &w.chars {
            match (!ch.is_ascii()).then(|| pick(ch)).flatten() {
                Some(l) => latin.push_str(l),
                None => latin.push(ch),
            }
        }
        if currency && !w.word.bytes().any(|b| b.is_ascii_digit()) {
            latin = latin.replace('$', "s");
        }
        if w.word.bytes().any(|b| b.is_ascii_uppercase()) && !w.word.bytes().any(|b| b.is_ascii_lowercase()) {
            latin = latin.to_uppercase();
        }
        let second = latin.chars().nth(1);
        if w.chars.first() == Some(&'\u{148e}') && second.is_some_and(|c| "aeou".contains(c)) {
            latin = format!("j{}", latin.chars().skip(1).collect::<String>());
        }
        if greek_style {
            latin = fix_greek_style(&latin, &w.chars);
        }
        out.push_str(&text[last..w.index]);
        out.push_str(&latin);
        last = w.index + w.word.len();
    }
    out.push_str(&text[last..]);
    out
}

// ---------------- other decoration ----------------

re!(ENCLOSED_TEST, r"[\u249c-\u24b5\[\u3010\u300e\u{1f110}-\u{1f1ff}]");
re!(PAREN_SMALL, r"[\u249c-\u24b5]");
re!(PAREN_CAP, r"[\u{1f110}-\u{1f129}]");
re!(EMOJI_RUN, r"(?:[\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}]\ufe0f?[ \u200b]*){2,}");
re!(EMOJI_ONE, r"([\u{1f150}-\u{1f189}])\ufe0f?");
fre!(EMOJI_BEFORE, r"([\u{1f150}-\u{1f169}\u{1f170}-\u{1f189}])\ufe0f?(?=\p{L})");
fre!(SPACED_FLAGS, r"(?<![\u{1f1e6}-\u{1f1ff}])(?:[\u{1f1e6}-\u{1f1ff}](?:\u200b|\u200c| {1,3})){2,}[\u{1f1e6}-\u{1f1ff}](?![\u{1f1e6}-\u{1f1ff}])");
re!(GAPS, r"[\u200b\u200c]| {2,}| ");
re!(REGIONAL, r"[\u{1f1e6}-\u{1f1ff}]");
re!(REGIONAL_RUN, r"[\u{1f1e6}-\u{1f1ff}]{3,}");
fre!(BRACKETED, r"(?<![A-Za-z0-9\]])(?:(?:\[[A-Za-z]\]|【[A-Za-z]】|『[A-Za-z]』)){3,}");
re!(BRACKETS, r"[\[\]【】『』]");

fn first(c: &regex::Captures, i: usize) -> u32 { c.get(i).and_then(|m| m.as_str().chars().next()).map_or(0, |c| c as u32) }
fn regional(s: &str) -> String {
    REGIONAL.replace_all(s, |c: &regex::Captures| letter_at(first(c, 0) - 0x1f1e6).to_ascii_uppercase().to_string()).into_owned()
}
fn squared(cp: u32) -> String { letter_at((cp - 0x1f150) % 0x20).to_ascii_uppercase().to_string() }

fn decode_enclosed(s: &str) -> String {
    if !ENCLOSED_TEST.is_match(s) {
        return s.to_string();
    }
    let s = PAREN_SMALL.replace_all(s, |c: &regex::Captures| letter_at(first(c, 0) - 0x249c).to_string());
    let s = PAREN_CAP.replace_all(&s, |c: &regex::Captures| letter_at(first(c, 0) - 0x1f110).to_ascii_uppercase().to_string());
    let s = EMOJI_RUN.replace_all(&s, |c: &regex::Captures| {
        EMOJI_ONE.replace_all(&c[0], |c: &regex::Captures| squared(first(c, 1))).replace('\u{200b}', "")
    });
    let s = fsub(&EMOJI_BEFORE, &s, |c| squared(c.get(1).and_then(|m| m.as_str().chars().next()).map_or(0x1f150, |c| c as u32)));
    let s = fsub(&SPACED_FLAGS, &s, |c| {
        let run = GAPS.replace_all(&c[0], |g: &regex::Captures| if g[0].chars().count() > 1 { " " } else { "" });
        regional(&run)
    });
    let s = REGIONAL_RUN.replace_all(&s, |c: &regex::Captures| {
        if c[0].chars().count() % 2 == 1 { regional(&c[0]) } else { c[0].to_string() }
    });
    fsub(&BRACKETED, &s, |c| BRACKETS.replace_all(&c[0], "").into_owned())
}

re!(FULLWIDTH, r"[\uff01-\uff5e\u3000]+");
re!(FULL_ALNUM, r"[\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]");
fn decode_fullwidth(s: &str) -> String {
    FULLWIDTH
        .replace_all(s, |c: &regex::Captures| if FULL_ALNUM.is_match(&c[0]) { nfkc(&c[0]) } else { c[0].to_string() })
        .into_owned()
}

re!(FLIP_MARKS, r"[ɐǝᴉɥɯɹʇʍʎƃɟʞ]");
re!(FLIP_RUN, r#"[A-Za-zɐǝᴉıɥɯɹʇʍʎƃɓɟʞɔɾʌן∀ƆǝƎℲפſ˥Ԁᴚ⊥∩Λ⅄ .,!?'"¡¿˙()_-]+"#);
re!(FLIP_NEUTRAL, r"^[qpudbnosxzlHIOSXZ\u027e\u0254\u028c\u05df.,!?'\u00a1\u00bf\u02d9 _()-]*$");
re!(SPLIT_SPACES, r" +");

fn kinds(s: &str) -> HashSet<&str> { FLIP_MARKS.find_iter(s).map(|m| m.as_str()).collect() }

fn decode_upside_down(s: &str) -> String {
    let marks = kinds(s);
    if marks.is_empty() || phonetic(s) {
        return s.to_string();
    }
    if !(marks.len() >= 4 || (marks.len() >= 2 && s.contains(['ǝ', 'ᴉ']))) {
        return s.to_string();
    }
    FLIP_RUN
        .replace_all(s, |c: &regex::Captures| {
            let run = &c[0];
            // JS split with a captured separator
            let mut parts = Vec::new();
            let mut at = 0;
            for m in SPLIT_SPACES.find_iter(run) {
                parts.push(&run[at..m.start()]);
                parts.push(m.as_str());
                at = m.end();
            }
            parts.push(&run[at..]);
            let flip: Vec<bool> = parts.iter().map(|p| FLIP_MARKS.is_match(p)).collect();
            let Some(mut start) = flip.iter().position(|&f| f) else { return run.to_string() };
            let mut end = flip.iter().rposition(|&f| f).unwrap_or(start);
            if parts.iter().zip(&flip).all(|(p, &f)| f || FLIP_NEUTRAL.is_match(p)) {
                start = 0;
                end = parts.len() - 1;
            }
            let middle = parts[start..=end].concat();
            if kinds(&middle).len() < 2 {
                return run.to_string();
            }
            let text: String = middle.chars().rev().map(flipped).collect();
            format!("{}{}{}", parts[..start].concat(), text, parts[end + 1..].concat())
        })
        .into_owned()
}

macro_rules! marks {
    () => {
        r"\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff"
    };
}
re!(ORNAMENT_TEST, r"[\u0f18\u0f19\u0f35\u0f37\u0f39\u0740-\u074a\u0488\u0489\u20dd-\u20e2\u20e4]");
re!(ORNAMENT, r"([^\u0f00-\u0fff\u0700-\u074f\u0400-\u052f0-9#*\ufe0f])[\u0f18\u0f19\u0f35\u0f37\u0f39\u0740-\u074a\u0488\u0489\u20dd-\u20e2\u20e4]+");
re!(DIRTY_TEST, concat!("[", marks!(), r"\u00ad\u180e\u200b-\u200d\u2060\ufeff]"));
fre!(INVISIBLE, r"([A-Za-z])[\u00ad\u180e\u200b\u200c\u200d\u2060\ufeff]+(?=[A-Za-z])");
re!(MARKED_WORD, concat!(r"(?:[A-Za-z0-9][", marks!(), r"]*|[\u00c0-\u024f\u1e00-\u1eff][", marks!(), r"]*)+"));
re!(ACCENT_TEST, concat!(r"[\u00c0-\u024f\u1e00-\u1eff", marks!(), "]"));
re!(CLUSTER, concat!("[^", marks!(), "][", marks!(), "]*"));
re!(ANY_MARK, concat!("[", marks!(), "]"));
re!(SPELLING, r"^[\u0300-\u0304\u0306-\u030c\u031b\u0323-\u0328\u032d\u032e\u0330\u0331]*$");
re!(STRIKE, r"[\u0332-\u0338\u033f\u035c-\u0362\u20d0-\u20f0]");

fn clean_word(word: &str) -> String {
    if !ACCENT_TEST.is_match(word) {
        return word.to_string();
    }
    let decomposed = nfd(word);
    let clusters: Vec<&str> = CLUSTER.find_iter(&decomposed).map(|m| m.as_str()).collect();
    if clusters.iter().all(|c| c.chars().count() == 1) {
        return word.to_string();
    }
    let stacks: Vec<Vec<char>> = clusters.iter().map(|c| c.chars().skip(1).collect()).collect();
    let mut out = decomposed.clone();
    let odd = stacks
        .iter()
        .filter(|m| m.len() >= 4 || (m.len() >= 2 && !SPELLING.is_match(&m.iter().collect::<String>())))
        .count();
    if odd >= 2 || stacks.iter().any(|m| m.len() >= 6) {
        out = ANY_MARK.replace_all(&out, "").into_owned();
    } else {
        let struck = stacks.iter().filter(|m| STRIKE.is_match(&m.iter().collect::<String>())).count();
        if struck > 0 && struck as f64 >= clusters.len() as f64 * 0.6 {
            out = STRIKE.replace_all(&out, "").into_owned();
        }
        let consonants = clusters.iter().filter(|c| !c.starts_with(|c: char| "aeiouyAEIOUY".contains(c))).count();
        if clusters.len() >= 3 && consonants >= 2 {
            for &mark in &stacks[0] {
                if stacks.iter().all(|m| m.contains(&mark)) {
                    out = out.replace(mark, "");
                }
            }
        }
    }
    if out == decomposed { word.to_string() } else { nfc(&out) }
}

fn clean_decorations(s: &str) -> String {
    let s = if ORNAMENT_TEST.is_match(s) { ORNAMENT.replace_all(s, "$1").into_owned() } else { s.to_string() };
    if !DIRTY_TEST.is_match(&nfd(&s)) {
        return s;
    }
    let s = fsub(&INVISIBLE, &s, |c| c[1].to_string());
    MARKED_WORD.replace_all(&s, |c: &regex::Captures| clean_word(&c[0])).into_owned()
}

fre!(SPACED_ORNAMENT, r"([A-Za-z])([✩✧✦★☆⋆✿❀❁～➤♦·•♡♥♛☠♪♫❄✟⚡꙳]|\u{1f525}|\u{1f338})(?=[A-Za-z]\2[A-Za-z]\2[A-Za-z])");

fn join_spaced_ornaments(s: &str) -> String {
    let Ok(Some(c)) = SPACED_ORNAMENT.captures(s) else { return s.to_string() };
    let e = regex::escape(&c[2]);
    let pattern = format!("[A-Za-z]?(?:{e} {e}?|{e}? {e}|{e})(?=[A-Za-z])|{e} {e}");
    let Ok(re) = Fancy::new(&pattern) else { return s.to_string() };
    fsub(&re, s, |hit| {
        let h = &hit[0];
        let mut out: String = h.chars().take(1).filter(char::is_ascii_alphabetic).collect();
        if h.contains(' ') {
            out.push(' ');
        }
        out
    })
}

// ---------------- core ----------------

re!(SMALL_CAP_RE, r"[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢꞯ]");
re!(SMALL_CAP_PAIR, r"[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢꞯ]{2,}");
re!(LETTER_WORD, r"[\p{L}\p{M}]+");
fre!(OGONEK_Q, r"\u01eb(?=[\u1d1cu])");

fn decode_small_caps(s: &str) -> String {
    if !SMALL_CAP_RE.is_match(s) {
        return s.to_string();
    }
    let styled_words = SMALL_CAP_PAIR.is_match(s);
    LETTER_WORD
        .replace_all(s, |c: &regex::Captures| {
            let word = &c[0];
            if !SMALL_CAP_RE.is_match(word) {
                return word.to_string();
            }
            let styled = fsub(&OGONEK_Q, word, |_| "q".to_string());
            let other = styled
                .chars()
                .any(|c| small_cap(c).is_none() && gc(c) == Gc::LowercaseLetter && !"xsqf".contains(c));
            if other || (word.chars().count() == 1 && !styled_words) {
                return word.to_string();
            }
            styled.chars().map(|c| small_cap(c).unwrap_or(c)).collect()
        })
        .into_owned()
}

fn is_raised(c: char) -> bool {
    matches!(c as u32, 0x2b0..=0x2b8 | 0x2e1..=0x2e3 | 0x1d2c..=0x1d6a | 0x1d9b..=0x1dbf | 0x2070..=0x209f | 0x2c7c..=0x2c7d)
}

fn is_math_symbol(chars: &[char], i: usize) -> bool {
    let at = |j: Option<usize>| j.and_then(|j| chars.get(j)).copied().unwrap_or(' ');
    let (ch, before, after) = (chars[i], at(i.checked_sub(1)), at(Some(i + 1)));
    if "ℂℍℕℙℚℝℤℓ".contains(ch) {
        return !is_letter(before) && !is_letter(after) && !chars.iter().any(|&c| ('\u{1d538}'..='\u{1d56b}').contains(&c));
    }
    if !is_raised(ch) || before.is_whitespace() || is_raised(before) || is_raised(after) {
        return false;
    }
    !is_letter(after) && !(is_letter(before) && is_letter(at(i.checked_sub(2))))
}

fn convert_plain(s: &str, quick: bool, opts: Opts) -> String {
    let s = decode_fullwidth(&decode_enclosed(s));
    let s = if !phonetic(&s) && !quick { decode_small_caps(&s) } else { s };
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    for (i, &ch) in chars.iter().enumerate() {
        if (ch as u32) < 0x2b0 || is_math_symbol(&chars, i) {
            out.push(ch);
        } else {
            standard_char(ch, &mut out);
        }
    }
    if !quick {
        out = limit_combining(&join_spaced_ornaments(&clean_decorations(&out)));
    }
    if !quick && opts.lookalikes {
        let decoded = decode_lookalikes(&decode_upside_down(&out));
        if decoded != out {
            out = join_spaced_ornaments(&clean_decorations(&decoded));
        }
    }
    if opts.super_mode { super_convert(&out) } else { out }
}

re!(PROTECTED, r"(?i)```(?s:.)*?```|`[^`\n]+`|https?://[^\s<>]+|<[@#:&!a][^>\s]*>|<a?:[A-Za-z0-9_]+:[0-9]+>|<t:[0-9]+(?::[a-zA-Z])?>");
re!(LINKS, r"(?i)https?:");

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct Opts {
    pub super_mode: bool,
    pub lookalikes: bool,
}

/// Converts `text`, leaving code, URLs, mentions, emoji and timestamps alone.
/// `quick` skips the expensive passes.
pub fn convert(text: &str, opts: Opts, quick: bool) -> String {
    if text.is_ascii() && !text.contains("][") {
        return text.to_string();
    }
    let mut out = String::new();
    let mut last = 0;
    for m in PROTECTED.find_iter(text) {
        out.push_str(&convert_plain(&text[last..m.start()], quick, opts));
        out.push_str(m.as_str());
        last = m.end();
    }
    out.push_str(&convert_plain(&text[last..], quick, opts));
    // Sunbird drops a rewrite that creates a new link.
    if LINKS.find_iter(&out).count() > LINKS.find_iter(text).count() {
        return text.to_string();
    }
    out
}

/// Builds the tables and regexes ahead of the first message.
pub fn warm_up() {
    let _ = convert("𝓗ｉ ᴀʙ ɧɛƖƖơ ǝpᴉsdn ⒜ a\u{336} Привет こんにちは", Opts { super_mode: true, lookalikes: true }, false);
}

pub const SAMPLE: &str = "𝓗𝓮𝓵𝓵𝓸 Ｈｅｌｌｏ Ⓗⓔⓛⓛⓞ ᴴᵉˡˡᵒ ɧɛƖƖơ Привет Γειά שלום こんにちは";
