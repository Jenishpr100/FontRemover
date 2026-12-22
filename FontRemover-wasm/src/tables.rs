pub const AZ: &[u8; 26] = b"abcdefghijklmnopqrstuvwxyz";

pub fn small_cap(c: char) -> Option<char> {
    const FROM: &str = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢꞯ";
    const TO: &str = "abcdefghijklmnoprstuvwyzq";
    FROM.chars().position(|x| x == c).and_then(|i| TO.chars().nth(i))
}

pub fn cyrillic(c: char) -> Option<&'static str> {
    Some(match c {
        'а' => "a", 'б' => "b", 'в' => "v", 'г' => "g", 'д' => "d", 'е' => "e", 'ж' => "zh", 'з' => "z", 'и' => "i",
        'й' => "y", 'к' => "k", 'л' => "l", 'м' => "m", 'н' => "n", 'о' => "o", 'п' => "p", 'р' => "r", 'с' => "s",
        'т' => "t", 'у' => "u", 'ф' => "f", 'х' => "kh", 'ц' => "ts", 'ч' => "ch", 'ш' => "sh", 'щ' => "shch",
        'ы' => "y", 'э' => "e", 'ю' => "yu", 'я' => "ya", 'і' => "i", 'ё' => "yo", 'ї' => "yi", 'є' => "ye",
        'ґ' => "g", 'ь' | 'ъ' => "",
        _ => return None,
    })
}

pub fn greek(c: char) -> Option<&'static str> {
    Some(match c {
        'α' => "a", 'β' => "v", 'γ' => "g", 'δ' => "d", 'ε' => "e", 'ζ' => "z", 'η' => "i", 'θ' => "th", 'ι' => "i",
        'κ' => "k", 'λ' => "l", 'μ' => "m", 'ν' => "n", 'ξ' => "x", 'ο' => "o", 'π' => "p", 'ρ' => "r",
        'σ' | 'ς' => "s", 'τ' => "t", 'υ' => "y", 'φ' => "f", 'χ' => "ch", 'ψ' => "ps", 'ω' => "o",
        _ => return None,
    })
}

pub fn hebrew(c: char) -> Option<&'static str> {
    Some(match c {
        'א' | 'ע' => "'", 'ב' => "b", 'ג' => "g", 'ד' => "d", 'ה' => "h", 'ו' => "v", 'ז' => "z", 'ח' => "ch",
        'ט' | 'ת' => "t", 'י' => "y", 'כ' | 'ך' | 'ק' => "k", 'ל' => "l", 'מ' | 'ם' => "m", 'נ' | 'ן' => "n",
        'ס' => "s", 'פ' => "p", 'ף' => "f", 'צ' | 'ץ' => "ts", 'ר' => "r", 'ש' => "sh",
        _ => return None,
    })
}

pub fn arabic(c: char) -> Option<&'static str> {
    Some(match c {
        'ا' => "a", 'ب' => "b", 'ت' => "t", 'ث' => "th", 'ج' => "j", 'ح' => "h", 'خ' => "kh", 'د' => "d", 'ذ' => "dh",
        'ر' => "r", 'ز' => "z", 'س' | 'ص' => "s", 'ش' => "sh", 'ض' => "d", 'ط' => "t", 'ظ' => "z", 'ع' => "'",
        'غ' => "gh", 'ف' => "f", 'ق' => "q", 'ك' => "k", 'ل' => "l", 'م' => "m", 'ن' => "n", 'ه' => "h", 'و' => "w",
        'ي' => "y", 'ة' | 'ى' | 'أ' => "a", 'ء' | 'ئ' | 'ؤ' => "'", 'إ' => "i", 'آ' => "aa",
        _ => return None,
    })
}

const KANA: &str = "あ a い i う u え e お o か ka き ki く ku け ke こ ko が ga ぎ gi ぐ gu げ ge ご go さ sa し shi す su せ se そ so \
ざ za じ ji ず zu ぜ ze ぞ zo た ta ち chi つ tsu て te と to だ da ぢ ji づ zu で de ど do な na に ni ぬ nu ね ne の no \
は ha ひ hi ふ fu へ he ほ ho ば ba び bi ぶ bu べ be ぼ bo ぱ pa ぴ pi ぷ pu ぺ pe ぽ po ま ma み mi む mu め me も mo \
や ya ゆ yu よ yo ら ra り ri る ru れ re ろ ro わ wa を o ん n ぁ a ぃ i ぅ u ぇ e ぉ o ゔ vu";

pub fn kana(c: char) -> Option<&'static str> {
    let mut it = KANA.split_whitespace();
    while let (Some(k), Some(v)) = (it.next(), it.next()) {
        if k.starts_with(c) {
            return Some(v);
        }
    }
    None
}

pub fn flipped(c: char) -> char {
    const PAIRS: &str = "ɐa qb ɔc pd ǝe ɟf ƃg ɓg ɥh ᴉi ıi ɾj ʞk ןl ɯm un dp bq ɹr ʇt nu ʌv ʍw ʎy ∀A ƆC ƎE ℲF פG ſJ ˥L ԀP ᴚR ⊥T ∩U ΛV ⅄Y WM MW ¡! ¿? ˙. ', ,' () )(";
    for p in PAIRS.split(' ') {
        let mut it = p.chars();
        if it.next() == Some(c) {
            return it.next().unwrap_or(c);
        }
    }
    c
}

/// (row, all capitals)
pub const ALPHABETS: &[(&str, bool)] = &[
    ("ą ც ƈ ɖ ɛ ʄ ɠ ɧ ı ʝ ƙ Ɩ ɱ ŋ ơ ℘ զ ཞ ʂ ɬ ų ۷ ῳ ҳ ყ ʑ", false),
    ("α в ¢ ∂ є ƒ g н ι נ к ℓ м η σ ρ q я ѕ т υ ν ω χ у z", false),
    ("ค ๒ ς ๔ є Ŧ ﻮ ђ เ ן к l ๓ ภ ๏ ק ợ г ร Շ ย ש ฬ א ץ չ", false),
    ("ǟ ɮ ƈ ɖ ɛ ʄ ɢ ɦ ɨ ʝ ӄ ʟ ʍ ռ օ ք զ ʀ ֆ ȶ ʊ ʋ ա Ӽ ʏ ʐ", false),
    ("ꪖ ᥇ ᥴ ᦔ ꫀ ᠻ ᧁ ꫝ ꠸ ꠹ ᛕ ꪶ ꪑ ꪀ ꪮ ρ ꪇ ᥅ ᦓ ꪻ ꪊ ꪜ ᭙ ᥊ ꪗ ɀ", false),
    ("α Ⴆ ƈ ԃ ҽ ϝ ɠ ԋ ι ʝ ƙ ʅ ɱ ɳ σ ρ ϙ ɾ ʂ ƚ υ ʋ ɯ x ყ ȥ", false),
    ("ą ҍ ç ժ ҽ ƒ ց հ ì ʝ ҟ Ӏ ʍ ղ օ ք զ ɾ ʂ է մ ѵ ա . վ Հ", false),
    ("ɑ ʙ ƈ ɗ є ƒ ɠ ɦ ί ʝ ƙ ℓ ɱ ɳ ø ƥ ʠ ɾ ʂ ƭ µ ѵ ɯ ӿ ƴ ȥ", false),
    ("ɑ ɓ ɔ ɗ ɘ ʄ ɠ ɦ ɨ ʝ ƙ ɭ ɱ ɲ ǿ ƥ ɋ ɼ ʂ ƭ ʉ ʋ ɰ χ ƴ ʐ", false),
    ("α β ϲ δ ε φ γ η ι ϳ κ λ μ ν ο . φ ρ ς τ υ ν ω χ γ ζ", false),
    ("å ß ¢ Ð ê £ g h ï j k l m ñ ð þ q r § † µ v w x ¥ z", false),
    ("ⱥ ƀ ȼ đ ɇ f ǥ ħ ɨ ɉ ꝁ ł m n ø ᵽ ꝗ ɍ s ŧ ᵾ v w x ɏ ƶ", false),
    ("₳ ฿ ₵ Đ Ɇ ₣ ₲ Ⱨ ł J ₭ Ⱡ ₥ ₦ Ø ₱ Q Ɽ ₴ ₮ Ʉ V ₩ Ӿ Ɏ Ⱬ", true),
    ("Ⱥ ฿ ¢ Đ € ₣ ₲ Ħ i j ₭ £ ₼ ₦ Ø ₱ q ₹ $ ₮ Ʉ v ₩ x ¥ ⱬ", true),
    ("Δ β Ć Đ € ₣ Ǥ Ħ Ɨ Ĵ Ҝ Ł Μ Ň Ø Ƥ Ω Ř Ş Ŧ Ữ V Ŵ Ж ¥ Ž", true),
    ("Λ B ᄃ D Σ F G Ή I J K ᄂ M П Ө P Q Я Ƨ Ƭ Ц V Щ X Y Z", true),
    ("ᗩ ᗷ ᑕ ᗪ ᗴ ᖴ ᘜ ᕼ I ᒍ K ᒪ ᗰ ᑎ O ᑭ ᑫ ᖇ ᔕ T ᑌ ᐯ ᗯ ᙭ Y ᘔ", false),
    ("ᗩ ᗷ ᑕ ᗪ ᙓ ᖴ ᘜ ᕼ ᒎ ᒎ ᛕ ᒪ ᗰ ᑎ ᗝ ᑭ ᕴ ᖇ ᔕ ᕝ ᑌ ᐯ ᗯ ᙭ ᖻ ᔓ", false),
    ("ᗩ ᕊ ᑕ ᗬ ᘿ ᖴ ᘜ ᕼ ᓰ ᒚ ᖽ ᒪ ᘻ ᘉ ᓍ ᕵ ᕴ ᖇ S ᖶ ᑘ ᐺ ᘺ ᘍ ᖻ ᗱ", false),
    ("ꍏ ꌃ ꉓ ꀸ ꍟ ꎇ ꁅ ꃅ ꀤ ꀭ ꀘ ꒒ ꎭ ꈤ ꂦ ᖘ ꆰ ꋪ ꌗ ꓄ ꀎ ᐯ ꅏ ꊼ ꌩ ꁴ", false),
    ("ꍏ ꌃ ꉓ ꀸ ꍟ ꎇ ꁸ ꃅ ꀤ ꀭ ꀘ ꒒ ꂵ ꈤ ꂦ ꉣ ꆰ ꋪ ꌗ ꓄ ꐇ ꀰ ꅐ ꊼ ꐟ ꁴ", false),
    ("ꋬ ꃳ ꉔ ꒯ ꏂ ꊰ ꍌ ꁝ ꒐ ꒻ ꀘ ꒒ ꂵ ꋊ ꄲ ꉣ ꆰ ꋪ ꌚ ꓅ ꒤ ꒦ ꅐ ꋠ ꌦ ꁴ", false),
    ("Ꮧ Ᏸ ፈ Ꮄ Ꮛ Ꭶ Ꮆ Ꮒ Ꭵ Ꮰ Ꮶ Ꮭ Ꮇ Ꮑ Ꭷ Ꭾ Ꭴ Ꮢ Ꮥ Ꮦ Ꮼ Ꮙ Ꮗ ጀ Ꭹ ፚ", false),
    ("Ꭺ Ᏼ Ꮯ Ꭰ Ꭼ Ꮀ Ꮐ Ꮋ Ꮖ Ꭻ Ꮶ Ꮮ Ꮇ Ꮑ Ꮎ Ꮲ Ꭴ Ꮢ Ꮪ Ꭲ Ꮼ Ꮩ Ꮃ X Ꭹ Ꮓ", false),
    ("ꓮ ꓐ ꓚ ꓓ ꓰ ꓝ ꓖ ꓧ ꓲ ꓙ ꓗ ꓡ ꓟ ꓠ ꓳ ꓑ . ꓣ ꓢ ꓔ ꓴ ꓦ ꓪ ꓫ ꓬ ꓜ", false),
    ("卂 乃 匚 ᗪ 乇 千 Ꮆ 卄 丨 ﾌ Ҝ ㄥ 爪 几 ㄖ 卩 Ɋ 尺 丂 ㄒ ㄩ ᐯ 山 乂 ㄚ 乙", false),
    ("卂 乃 匚 ᗪ 乇 千 Ꮆ 卄 工 ﾌ 长 ㄥ 爪 几 口 ㄗ Ɋ 尺 丂 丅 ㄩ ᐯ 山 乂 ㄚ 乙", false),
    ("ﾑ 乃 c d 乇 ｷ g ん ﾉ ﾌ ズ ﾚ ﾶ 刀 o ｱ q 尺 丂 ｲ u √ w ﾒ ﾘ 乙", false),
    ("ል ጌ ር ዕ ቿ ቻ ኗ ዘ ጎ ጋ ጕ ረ ጠ ክ ዐ የ ዒ ዪ ነ ፕ ሁ ሀ ሠ ሸ ሃ ጊ", false),
    ("ᚨ ᛒ ᚲ ᛞ ᛖ ᚠ ᚷ ᚺ ᛁ ᛃ ᚲ ᛚ ᛗ ᚾ ᛟ ᛈ ᚲ ᚱ ᛊ ᛏ ᚢ ᚹ ᚹ . ᛁ ᛉ", false),
    ("а . с ԁ е ғ . һ і ј . ӏ . . о р ԛ . ѕ . . . ԝ х ү .", false),
];

pub const EXTRA_LETTERS: &[(char, &str)] = &[
    ('ᚲ', "k"), ('ᚦ', "th"), ('ᛜ', "ng"), ('ᛋ', "s"), ('Ɩ', "l"), ('ı', "i"), ('ȷ', "j"), ('ɩ', "i"), ('ʋ', "v"),
];

pub const STRONG: &str = "ʄɧʝɱʂɬῳʑℓɮɢɦʟʍʀȶʏʐɀϝʅɳϙɾƚɯʙʠɘɭǿɋɼɰϲϳɉꝁᵽꝗɍɏƶⱧⱠɎⱫⱬŴƧᗩᗷᗪᗴᖴᘜᕼᗰᖇᗯᘔᙓᗝᕴᖻᕊᗬᘿᒚᖽᘻᘉᓍᕵᖶᑘᘺᘍᗱᖘɊ";
