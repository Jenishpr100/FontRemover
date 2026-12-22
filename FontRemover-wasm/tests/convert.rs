use fontremover::convert::{Opts, SAMPLE, convert};
use fontremover::walk::{Cache, Cfg, Run, routes};

fn std(s: &str) -> String { convert(s, Opts { super_mode: false, lookalikes: true }, false) }
fn sup(s: &str) -> String { convert(s, Opts { super_mode: true, lookalikes: true }, false) }

#[test]
fn styles() {
    let cases = [
        ("𝓗𝓮𝓵𝓵𝓸 Ｈｅｌｌｏ Ⓗⓔⓛⓛⓞ ᴴᵉˡˡᵒ", "Hello Hello Hello Hello"),
        ("ɧɛƖƖơ", "hello"),
        ("ʜᴇʟʟᴏ ᴡᴏʀʟᴅ", "hello world"),
        ("ǝpᴉsdn uʍop", "down upside"),
        ("⒣⒤ 【h】【e】【y】 🅷🅴🆈", "hi hey HEY"),
        ("h̶e̶l̶l̶o̶ w̷o̷r̷l̷d̷", "hello world"),
        ("h✩e✩l✩l✩o", "hello"),
        ("卂乃匚", "abc"),
        ("Ｈｉ！　ｔｈｅｒｅ", "Hi! there"),
    ];
    let mut bad = Vec::new();
    for (i, want) in cases {
        let got = std(i);
        if got != want {
            bad.push(format!("{i} -> {got:?}, want {want:?}"));
        }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

#[test]
fn leaves_real_text() {
    for s in ["Привет, как дела?", "Γειά σου", "x⁴ + H₂O ≈ 5 µm", "Tiếng Việt café naïve", "שלום", "مرحبا", "こんにちは", "/həˈloʊ/", "™ № ¯\\_(ツ)_/¯", "`𝓬𝓸𝓭𝓮` https://x.com/𝓪 <@123>"] {
        assert_eq!(std(s), s);
    }
}

#[test]
fn super_mode() {
    assert_eq!(sup("Привет"), "Privet");
    assert_eq!(sup("Γειά"), "Geia");
    assert_eq!(sup("こんにちは きょう がっこう"), "konnichiha kyou gakkou");
    println!("SAMPLE std: {}\nSAMPLE super: {}", std(SAMPLE), sup(SAMPLE));
}

fn clock() -> u64 { 0 }

#[test]
fn walks() {
    let mut cache = Cache::default();
    let mut run = Run { cfg: Cfg::default(), cache: &mut cache, me: Some("1".into()), now: clock, hurry: 9, deadline: 9, ran_short: false, changed: false };
    let mut msg = serde_json::json!({"channel_id":"5","content":"𝓱𝓲","author":{"id":"2","global_name":"𝓑𝓸𝓫","username":"𝓫","display_name_styles":{"a":1}},
        "mentions":[{"id":"1","global_name":"𝓜𝓮"}],"embeds":[{"fields":[{"name":"𝓷","value":"𝓿"}]}],"components":[{"type":1,"components":[{"label":"𝓸𝓴","custom_id":"𝓴"}]}],
        "poll":{"question":{"text":"𝓺"},"answers":[{"poll_media":{"text":"𝓪"}}]},"referenced_message":{"content":"𝔂𝓸"}});
    run.response(&mut msg);
    let s = msg.to_string();
    for want in ["\"hi\"", "\"Bob\"", "\"display_name_styles\":null", "𝓜𝓮", "\"username\":\"𝓫\"", "\"ok\"", "\"custom_id\":\"𝓴\"", "\"yo\"", "\"q\"", "\"a\"", "\"v\""] {
        assert!(s.contains(want), "{want} in {s}");
    }
    assert!(run.changed);
    assert_eq!(routes(true, false, "/channels/1/messages?limit=50"), (true, false, false));
    assert_eq!(routes(true, false, "/users/2/profile"), (false, true, false));
    assert_eq!(routes(true, false, "/guilds/2/roles"), (false, false, true));
}

#[test]
fn speed() {
    let t = std::time::Instant::now();
    fontremover::convert::warm_up();
    println!("warm up {:?}", t.elapsed());
    let t = std::time::Instant::now();
    for i in 0..1000 { std(&format!("𝓗𝓮𝓵𝓵𝓸 ɧɛƖƖơ {i} 😀 café")); }
    println!("1000 msgs {:?}", t.elapsed());
}
