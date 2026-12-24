/**
 * CHÂN DUNG KHÁCH — một nước, đơn lên trong khoảng ngày đang chọn (Sỹ Anh yêu cầu 21/12/2026: "đưa cái này vào dashboard,
 * phần khách hàng, áp dụng cho tất cả các thị trường", sau bản phân tích tay khách Singapore cùng ngày).
 *
 * POS không lưu giới tính, quốc tịch, tuổi. Nên:
 *   • giới tính + nhóm khách ĐOÁN THEO HỌ TÊN trên đơn (đoán được thì ghi, không chắc thì "Chưa rõ" — không ép);
 *   • khu vực + nơi nhận hàng đọc từ địa chỉ, theo cách ghi địa chỉ của từng nước;
 *   • giờ đặt chỉ tin ở đơn landing page (giờ khách bấm gửi); đơn inbox mang giờ SALE lên đơn, không phải giờ khách nhắn;
 *   • tuổi lấy ở Meta (route đọc breakdown tuổi × giới tính của camp nước đó) — không nằm trong file này.
 *
 * Tỷ lệ giao = giao được ÷ (giao được + hoàn + giao hỏng), đúng luật tab Giao hàng theo SP.
 *
 * Hàm thuần, không đọc file / database — để test được (tests/customer-portrait.test.cjs).
 */
import type { DeliveryStage } from "./delivery-stage";

// ═══════════════════════════════════════════════════════════════════
// Chữ
// ═══════════════════════════════════════════════════════════════════

/** Bỏ dấu tiếng Việt / Latin, chữ thường. "đ" → "d". */
export function fold(s: string): string {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
}
const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
const tokensOf = (s: string) => fold(s).replace(/[^a-z\s'-]/g, " ").split(/\s+/).filter((t) => t.length > 1 && !/^(mr|mrs|ms|miss|madam|maam|sir|jr|sr|ii|iii)$/.test(t));

const RE_HAN = /\p{Script=Han}/u;
const RE_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const RE_HIRA = /\p{Script=Hiragana}/u;
const RE_ARABIC = /\p{Script=Arabic}/u;
const RE_THAI = /\p{Script=Thai}/u;
const RE_MYANMAR = /\p{Script=Myanmar}/u;
const RE_VN_MARK = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

// ═══════════════════════════════════════════════════════════════════
// Tên → giới tính + nhóm khách
// ═══════════════════════════════════════════════════════════════════

export type Gender = "nu" | "nam" | "?";
export type GroupId = "PH" | "ID" | "VN" | "NA" | "AR" | "AF" | "MM" | "TH" | "HOA" | "JP" | "MY" | "KATA" | "?";

/** Tên gọi của nhóm — một số nhóm đổi chữ theo nước (người Hoa ở Đài là người bản xứ). */
export function groupLabel(g: GroupId, market: string): string {
    switch (g) {
        case "PH": return "Philippines";
        case "ID": return "Indonesia";
        case "VN": return "Việt Nam";
        case "NA": return "Nam Á (Ấn, Pakistan, Sri Lanka, Nepal…)";
        case "AR": return "Ả Rập";
        case "AF": return "Châu Phi";
        case "MM": return "Myanmar";
        case "TH": return "Thái Lan";
        case "HOA": return market === "TW" ? "Người Đài (tên chữ Hán)" : market === "SG" ? "Người Hoa (dân Sing)" : "Người Hoa";
        case "JP": return "Người Nhật";
        case "MY": return "Mã Lai (dân Sing)";
        case "KATA": return "Người nước ngoài (tên viết katakana)";
        default: return "Chưa rõ";
    }
}
export const GENDER_LABEL: Record<Gender, string> = { nu: "Nữ", nam: "Nam", "?": "Chưa rõ" };

// Tên riêng hay gặp (đã bỏ dấu, chữ thường). Chỉ ghi tên ít nhầm giới; tên dùng cho cả hai giới thì không ghi.
const PH_F = set(`maria ma mary marie marites maritess maritez lorna rowena jocelyn joselyn analyn annalyn ana anna ann anne annie
 jenny jennifer jennylyn joy joyce grace gracia cecile cecilia regine faith irene lourdes lulu maribeth maricel maricar marilou marilyn
 merlyn merly emelyn emily camilla camille beatriz bea rosemarie rose rosa rosalie rosario rosita rosalinda rhea rea rachel raquel liza
 lisa elizabeth beth betty evelyn eva eve edna elena helen helena ellen eden erlinda linda lani leah lea lyn lynn lyka lovely princess
 queenie angel angela angelica angelie angie april mae mayet jasmine jessa jessica jesusa jovelyn jovy juliet julie julia janet janice
 janeth jane jean jeanette jeanie jeanielyn jeannie jinky jona jonalyn josephine josie judith judy karen kristine christine cristina
 christina catherine katherine kathy cathy lady lilibeth liezl liezel lorena loreta lorie luz lucy lucia luisa marjorie marlyn marivic
 marlene melanie melba melinda mercy merlie michelle mila milagros mylene myrna nancy nelia nenita nerissa nida nina noemi nora norma
 olivia pamela patricia pauline pearl perla precy precious rebecca remedios rena rhodora ria riza rizza rodelyn rowela ruby ruth sally
 sandra sarah sara sharon sheila shiela shirley sonia susan susana sylvia teresa theresa tess tessie thelma vanessa veronica victoria
 vilma virginia vivian wilma yolanda zenaida xyleen erika erica gina gemma glenda gloria haydee imelda irma ivy jhoanna joan joanne
 johanna jolina kaye kristel lilia lorelie lovelyn madel marianne maryjane nanette nelly nimfa ofelia pilar rosalyn rosemary sheryl
 tina venus wendy yvonne zaida flordeliza flor charlyn cherry cheryl concepcion corazon cora daisy dolores divina elvira estrella
 fe gilda grecia hazel honey jhoy jocel joycelyn leonora loida lolita lorelyn luzviminda mylene nerie nilda rowelyn ruffa susie
 trinidad violeta weng zeny emma alma amor bernadette charito dorothy ester esther felisa gertrudes jenelyn marlou mirasol rebecca
 lourdes marife marilou ivy roselyn arlene arlyn aileen eileen editha emelita evangeline jennica juvy merlinda rosie marina
 agnes lucille belen marytes mavic ihrene matet charity inday rozie chel jhing pepay marichu gemalyn jovita karenlynne marelen
 annabelle cristy aurora bebeth beverly cherrie clarissa connie criselda dina elsa elvie fely ging hilda isabel jenalyn jona joji
 lorenza lucena luningning marlyn merlita mylin nerissa noreen novie remy riza rubylyn shiela teodora vergie wilma
 alice brenda thess jing bhaby baby cel zhel nonet snowy
 bhel maricon leny nene malou jhen amy meidi jolin virgie maricris jessie riz nory elli marian cely mariecris diane arcelie ligaya
 marirose imee aireen emely bernadeth jannete jenifer mari lily novy emmie mayeth lizyl amie sophie menchie shielamae lotlot margie
 retchel lanie chona hermogena analiza laly richelle jeana gie merlina tonina eufrecina darwina rowella carla clara coral irenea
 narsesa elsie ellaine gerlie haidee anncherry jeannyfer cheche nolie norie iris marjie jocelyne luzzy monah krystal debbie amber
 stella queen divine nelda antoniet krystal`);
const PH_M = set(`john jon jonathan juan jose joseph joel jun mark marc marco marcos mario mike michael miguel manuel antonio tony anthony
 andrew andres alex alexander albert alberto alfredo allan alan arnel arnold arthur benjamin ben bernard bong carlo carlos cesar
 christian chris christopher daniel danny danilo dante david dennis dexter domingo eduardo edward edwin efren eric ernesto federico
 felix fernando francis francisco frank franky gabriel gary george gerald gilbert gregorio henry ian jaime james jayson jason jeffrey
 jerome jerry jesus jimmy joey jojo jomar jonas jordan jorge joshua julius kenneth kevin larry lawrence leo leonardo lito louie lourence
 luis manny marlon martin melvin nestor noel norman oliver oscar pablo patrick paul pedro peter philip ramon randy raul raymond
 reynaldo ricardo richard rico robert roberto rodel rodolfo rogelio roland romeo ronald ronnie roy ruben ryan salvador samuel sergio
 steven teodoro tomas victor vincent virgilio wilfredo william willy agapito aris rey rolando renato ricky rommel arturo bienvenido
 crisanto ernie gerry jericho joven junjun leonardo nicholas rene rodrigo rudy sonny wilson
 albert peter dean henderson elmer jonel reymond rowel ariel benjie dindo edgar emerson jhon jonjon ramil rodney
 anton dave benny justin ferdie drexel guillermo abner dale romel elmar froilan marvin ruel joeharly meljay jandel wendale alfred
 lucas earl aries josemarie joe sanny neil thomas benedict fabian jesse dominic emmanuel emanuel edison nickson sedrick johnson hamlet`);
// Indonesia — gồm cả đuôi tên rất Indonesia (-wati, -yati, -ningsih…) ở ID_SUFFIX.
const ID_F = set(`siti sri dewi ani yanti wati sumiati supiati suryani susanti lestari rahayu yuliani puji ratna rina rini nining ningsih tuti
 tutik endang eni ika indah intan fitri fatimah hayati yati wulan putri ayu kartini sulastri suprihatin suparmi sumarni surtini parnih
 lastri indrawati nujah yuli yuni yeni tini titin warsini sukarni sunarti suwarni umi uswatun wiwik winarti juminten ernawati
 kusmiati sumini painem sutini nurhayati nurlela rohmah romlah aminah
 ratri srikandi ermawatin sari iqfah imas euis ating neneng ainun rohaeti neni evi nyai ati melati nisa setia toyyiba masiroh
 fitriani fanisya cinta nur`);
const ID_M = set(`agus budi bambang joko slamet sutrisno supriyadi heru hendra rudi wahyu yanto eko adi dedi dodi iwan`);
const ID_SUFFIX = /(wati|yati|ningsih|ningrum|sih|astuti|ningtyas|iyah|lestari|rahayu)$/;
const NA_F = set(`priya pradeepa lakshmi devi kumari geeta gita sita radha rani shanti sunita anita kavita pooja neha divya deepa meena
 rekha lalitha lakmali priyadarshani chathurika dilini nilmini sanduni anjali sapna sushila parvati kamala
 heera sreeja neethu thilini ireshika aruna nirusha priyanthi uththara saththiya mouni nusrat`);
const NA_M = set(`kumar raj rajesh ramesh suresh srikanth rupak ravi rahul arjun vijay sanjay ajay anil sunil manoj deepak prakash
 ganesh mohan krishna magalingam makathevan abbai naidu jayabalan sandeep pradeep naveen arun rakesh mahesh dinesh
 rohit vinodkumar sumesh prasad saiju jinson aftab shahzad prabakaran manikandan subinsundaran srithar akash amit midhun mithun
 roshan jasbir joby farhan fazel rehmam nadeem rafiqul basher rijvan razaq shitkumar murugavel jagadish ahasan mujib sahil lal geet`);
const NA_SURNAME = set(`kumar singh kaur sharma patel reddy rao nair pillai iyer menon gupta shah das mishra yadav naidu raj suppiah
 madasu londhe jayabalan mariadass gunasekara gunasekera perera silva fernando jayasinghe wickramasinghe bandara dissanayake herath
 gurung tamang rai magar thapa shrestha khatri bhandari karki khadka chaudhary hossain rahman uddin akter begum khatun chowdhury
 mattoo ullah mirza rozario cardozo dias mendis lobo rebeiro kumara liyanage keeneri udas islam masih chandana`);
const NA_SUFFIX = /(appa|murthy|singhe|sekara|sekera|wardena|wardana|nathan|swamy|bhai|ben)$/;
const AR_F = set(`fatima fatma aisha aysha maryam noor nour noura amina khadija zainab layla leila salma huda hana rania lubna reem dana
 hessa mariam`);
const AR_M = set(`mohammed mohamed muhammad mohammad mohamad ahmed ahmad ali omar umar khalid abdul abdulla abdullah abdulrahman abdulaziz
 hassan hasan hussain hussein ibrahim ismail yusuf youssef mustafa mostafa hamza bilal tariq faisal saeed sultan nasser majid rashid
 ayoub mahmoud jamal salem saleh fahad turki nawaf syed`);
// Dân Mã Lai ở Sing: dấu hiệu tên Hồi giáo kiểu Mã (binte, haji, mat…).
const MY_MARK = set(`bin binte binti bte bt haji hajjah mat osman ahmad hamdan jaffar wahap kassim kasim salleh ismail yusof yaacob`);
const MY_F = set(`hamidah kamisah salmah zaleha norlizah rosinah roslynn imah mariam noraini norhayati rohani rosnah zainab faridah
 halimah hasnah aminah`);
const VN_SURNAME = set(`nguyen tran le pham hoang huynh phan vu vo dang bui do ho ngo duong ly dao dinh truong lam luong trinh mai cao
 ta quach tong kieu thai lai la ha doan chau`);
const HOA_SURNAME = set(`tan lim lee ng ong wong chan chia chong goh teo koh chua yeo low sim toh tay lau leong foo ang yap quek seah heng
 soh loh kwek neo poh chew khoo lai liew liu loo boey chee chin choo chng ho hong kang kee kok lam leow lin mok ooi pang pek quah sia
 siew tham ting wee woo yong zhang wang chen huang zhou liu wu tsai hsu hsieh chang cheng kuo`);
const MM_MARK = set(`nant khine aung kyaw thein zaw myint moe htet hlaing thida nyein seinn mya thandar khin naw hnin phyu su`);
// Châu Phi (vùng Vịnh có nhiều): tên / họ Nigeria, Ghana, Ethiopia, Kenya hay gặp.
const AF_MARK = set(`kwame kofi kwabena kwaku adewumi ikechukwu nnamdi omeje badejo aderonke fikerte alemitu aschalew chukwu okafor oluwa
 adeyemi babatunde emeka obinna olu mensah owusu asante boateng tesfaye haile gebre kebede alemu bekele wanjiru kamau otieno ochieng
 mwangi njeri malachy adebayo olumide chidi ngozi abebe girma`);
const PH_SURNAME = set(`santos reyes cruz bautista garcia mendoza gonzales ramos aquino castillo villanueva torres flores rivera lopez
 marcos santiago tabugan dalida batoon batingal llaneta ontoria armesa fabria partoss silvestre cervantes torillas bullag sarion casa
 sasil delacruz dela delos de la gomez navarro sicat flormata cinco tuliao sudio tunacao filosopo beleno sanidad pattaui bagaoisan
 somosa ocampo pascual salazar soriano mercado manalo dizon domingo gutierrez francisco hernandez valdez morales perez rodriguez
 ramirez agustin mangubat macaraeg lacson cabrera abad alcantara aguilar baluyot cortez dimaculangan magbanua malabanan panganiban
 gregorio tolentino vicera cordova mislang andallo libed abrasado talisay balili villanueva
 oliveros tinaja montenegro compis fajardo waradji guaso valles miranda ballesteros delmo mamuad paderes cainggal cajandab navarrete
 balading dajab briones acunin casas salmingo esjuarra erojo fadullo galarita guindalos caranay pisuena laguiamuda tupas arceo antolin
 quema mampao gallardo mangadang perigil mantos mancolintas calumpang regala lope ayuban bungcaras sison canonizado`);
// Tên đuôi -a là tên nam (ngoại lệ của luật đuôi -a → nữ).
const MALE_A = set(`joshua luca nikola mustafa mostafa hamza krishna rama isa elisha jonah ezra garcia dela abba kuya sasha`);
const FEMALE_O = set(`flor charo`);

// Tên nữ / nam người nước ngoài viết katakana (khách Nhật phần lớn là chị em Philippines lấy chồng Nhật).
const KATA_F = ["マリア", "マリテス", "ジャニス", "ルルデス", "イメルダ", "エスメラルダ", "ザリナ", "ノヴァ", "ロウェナ", "ジョセリン", "メリー", "アナ", "ローナ",
    "グレース", "エミリー", "ジェニー", "ジェニファー", "ロサ", "ローズ", "エヴリン", "エブリン", "マリベス", "マリセル", "マリルー", "ジョイ", "ヘレン", "リンダ", "エレナ", "クリスティーナ",
    "カトリーナ", "ジャネット", "シェイラ", "シーラ", "メルリン", "テレサ", "マリサ", "マリセ", "ヴィルマ", "ビルマ", "イザベル", "アンジェリカ", "ミラ", "リザ", "ジーナ", "ノルマ", "エルリンダ",
    "アイリーン", "マイ", "ミシェル", "レジーナ", "カルメン", "フロリダ", "ドロレス", "ルース", "サラ", "ナンシー", "エヴァ", "エバ",
    "ヘレナ", "プレシー", "ベイビー", "アーリーン", "キャサリン", "デビー", "マルレーネ", "ニムファ", "メイ", "アン", "アメリタ", "グウェン", "アイラ",
    "ルビスミンダ", "ジェラルディン", "ロレタ", "ルズビミンダ", "リネルダ", "エディレナ", "マーレーン", "マコラゾン", "アニタ", "アンジー", "ネリー", "クリサンタ",
    "エマ", "ダリー", "ヒデリサ", "ビオリー", "ドビリン", "コラマール", "ガーリー", "ルス", "リン", "マリ", "ジョアン", "ジュディ", "シェリル", "ジョセフィン"];
const KATA_M = ["ジョン", "ホセ", "マーク", "マイケル", "ピーター", "ジョセフ", "アントニオ", "フランシス", "ダニエル", "ロメオ", "マノロ", "マルセロ", "アレクサンダー", "ジュニア"];
const KATA_VN = ["グエン", "チャン", "ファム", "レー", "ホアン", "フイン", "ヴー", "ブイ", "ドー", "ダン", "ゴー", "ズオン"];
const KATA_ID = ["シティ", "スリ", "デウィ", "ヌル", "ヌスリ"];

// Tiếng Việt (giữ dấu): tiếng gọi đầu tên, tên lót, tên riêng.
// Tiếng gọi có dấu chắc chắn; không dấu ("chu", "co") có thể là họ (Chu Thị Lượng) nên xét sau tên lót thị / văn.
const VN_F_PREFIX = /^(chị|cô|bà|mẹ|dì|thím|mợ|em gái)\s/i;
const VN_M_PREFIX = /^(anh|chú|ông|cậu|em trai|bố)\s/i;
const VN_F_PREFIX_ASCII = /^(chi|co|ba|me)\s/i;
const VN_M_PREFIX_ASCII = /^(chu|ong|cau)\s/i;
const VN_F_NAME = set(`hương lan hoa mai linh trang thảo hằng nga nhung thủy thuỷ yến phương hạnh loan liên oanh huyền dung my mỹ vân hồng cúc
 đào thu thư quyên uyên vy nhi trinh tuyết lụa diệu ly trúc hiền huệ nhàn thơ tiên kiều ngân lệ thắm sương chi diễm duyên nguyệt phượng
 quế quỳnh tươi hiên hường lài lựu mận nương thoa thoan thùy thúy xoan hảo hoà ngọc hà kim`);
const VN_M_NAME = set(`hùng dũng tuấn nam long sơn cường thắng đức trung quang hiếu toàn tùng phong đạt tài việt phúc phước huy khoa khải
 kiên lâm lực mạnh nghĩa phát quân thịnh tiến trí trọng vinh vũ chiến công danh định hào hiệp hưng khang lộc luân nhật phú quốc tân
 thiện thông thuận tín toản triều tuyên vĩnh sang thức tuân hoạt hiển tấn hải thành đăng thái kiệt lợi nhựt toại bảo cu trường kỳ tuần luật`);
// Tên không dấu: chỉ tên KHÔNG trùng nhau khi bỏ dấu giữa hai giới.
const VN_F_ASCII = new Set([...VN_F_NAME].map(fold));
const VN_M_ASCII = new Set([...VN_M_NAME].map(fold));
for (const x of [...VN_F_ASCII]) if (VN_M_ASCII.has(x)) { VN_F_ASCII.delete(x); VN_M_ASCII.delete(x); }

/** Giới tính theo tên Việt (chợ Việt Nam, hoặc tên Việt ở nước khác). null = không rõ. */
function vnGender(raw: string): Gender | null {
    const s = raw.trim().toLowerCase().replace(/\s+/g, " ");
    if (VN_F_PREFIX.test(s)) return "nu";
    if (VN_M_PREFIX.test(s)) return "nam";
    const words = s.split(" ");
    if (words.includes("thị") || words.includes("thi")) return "nu";
    if (words.includes("văn") || words.includes("van")) return "nam";
    if (VN_F_PREFIX_ASCII.test(s)) return "nu";
    if (VN_M_PREFIX_ASCII.test(s)) return "nam";
    const last = words[words.length - 1];
    if (VN_F_NAME.has(last)) return "nu";
    if (VN_M_NAME.has(last)) return "nam";
    if (VN_F_ASCII.has(last)) return "nu";
    if (VN_M_ASCII.has(last)) return "nam";
    return null;
}

/** Giới tính theo một từ tên Latin (đã bỏ dấu). */
function tokenGender(t: string): Gender | null {
    if (PH_F.has(t) || ID_F.has(t) || NA_F.has(t) || AR_F.has(t) || MY_F.has(t)) return "nu";
    if (PH_M.has(t) || ID_M.has(t) || NA_M.has(t) || AR_M.has(t)) return "nam";
    return null;
}
const F_STRONG = /(lyn|lynn|lynne|line|leen|lene|len|ette|elle|ita|ina|tes|vic|chu)$/;
/** Đuôi tên. `first` = từ đầu của họ tên — luật đuôi -a / -o chỉ tin ở từ đầu: họ Philippines rất hay tận cùng -o, -a (Aquino, Baysa). */
function suffixGender(t: string, first: boolean): Gender | null {
    if (t.length < 3) return null;
    if (F_STRONG.test(t) || ID_SUFFIX.test(t)) return "nu";
    if (!first || PH_SURNAME.has(t)) return null;
    if (t.endsWith("a") && !MALE_A.has(t)) return "nu";
    if (t.endsWith("o") && !FEMALE_O.has(t)) return "nam";
    return null;
}

/** Đuôi họ kiểu Tây Ban Nha / Philippines (Fernandez, Delgado, Romero, Castillo, Sumayag…). */
const SPANISH_END = /(ez|ado|ada|ero|era|illo|illa|ino|ito|ano|ales|ida|ayo|edo|uela|uelo|ag|og|an|on)$/;

export type NameGuess = { gioi: Gender; nhom: GroupId };

/** Đoán giới tính + nhóm khách từ họ tên. `market` = mã shop (TW, SG, JP, AE, AEL, SA, VN). */
export function guessName(market: string, rawName: string): NameGuess {
    const raw = String(rawName || "").trim();
    if (!raw || /^test\b|vui long xoa/i.test(raw)) return { gioi: "?", nhom: "?" };
    const gulf = market === "AE" || market === "AEL" || market === "SA";

    // Việt Nam: khách là người Việt, chỉ đoán giới tính.
    if (market === "VN") return { gioi: vnGender(raw) || "?", nhom: "VN" };

    // Theo chữ viết.
    if (RE_KANA.test(raw)) {
        const g: Gender = KATA_F.some((n) => raw.includes(n)) ? "nu" : KATA_M.some((n) => raw.includes(n)) ? "nam" : "?";
        if (KATA_VN.some((n) => raw.includes(n))) return { gioi: g, nhom: "VN" };
        if (KATA_ID.some((n) => raw.includes(n))) return { gioi: g === "?" ? "nu" : g, nhom: "ID" };
        if (g !== "?") return { gioi: g, nhom: "PH" };
        // Họ tên toàn hiragana / kanji + hiragana = tên Nhật. Người Nhật không viết tên mình bằng katakana; ở chợ Nhật camp nhắm
        // tệp PHI nên tên katakana không nhận ra coi là chị em Philippines (KATA ở nước khác).
        if (RE_HIRA.test(raw) && !/[\p{Script=Katakana}]/u.test(raw.replace(/ー/g, ""))) return { gioi: g, nhom: "JP" };
        return { gioi: g, nhom: market === "JP" ? "PH" : "KATA" };
    }
    if (RE_HAN.test(raw)) return { gioi: "?", nhom: market === "JP" ? "JP" : "HOA" };
    if (RE_ARABIC.test(raw)) return { gioi: "?", nhom: "AR" };
    if (RE_THAI.test(raw)) return { gioi: "?", nhom: "TH" };
    if (RE_MYANMAR.test(raw)) return { gioi: "?", nhom: "MM" };

    const toks = tokensOf(raw);
    if (!toks.length) return { gioi: "?", nhom: "?" };

    // Giới tính: tên riêng có trong danh sách → đuôi tên của từ đầu, rồi từ thứ hai.
    let gioi: Gender = "?";
    const vn = RE_VN_MARK.test(raw) || (toks.length >= 2 && (VN_SURNAME.has(toks[0]) || VN_SURNAME.has(toks[toks.length - 1]))
        && toks.some((t) => t === "thi" || t === "van" || VN_SURNAME.has(t)));
    if (vn) gioi = vnGender(raw) || "?";
    if (gioi === "?" && toks.some((t) => t === "binti" || t === "binte" || t === "bte" || t === "bt" || t === "hajjah")) gioi = "nu";
    if (gioi === "?" && toks.includes("bin")) gioi = "nam";
    // Họ Philippines trùng tên nam (Gregorio, Domingo, Marcos…) chỉ tính là tên khi đứng đầu.
    if (gioi === "?") for (const [i, t] of toks.entries()) { if (i > 0 && PH_SURNAME.has(t)) continue; const g = tokenGender(t); if (g) { gioi = g; break; } }
    if (gioi === "?") gioi = suffixGender(toks[0], true) || toks.slice(1).map((t) => suffixGender(t, false)).find(Boolean) || "?";
    if (gioi === "?" && market === "SG" && toks.some((t) => /[^l]ah$/.test(t) && !AR_M.has(t))) gioi = "nu";   // tên Mã nữ: Manisah, Hamidah

    // Nhóm khách.
    const has = (s: Set<string>) => toks.some((t) => s.has(t));
    const phSign = has(PH_SURNAME) || has(PH_F) || has(PH_M) || toks.some((t) => /(lyn|lynn)$/.test(t));
    let nhom: GroupId = "?";
    if (vn) nhom = "VN";
    else if (has(MM_MARK) && market === "SG" && toks.filter((t) => MM_MARK.has(t)).length >= 1 && !has(PH_F) && !has(ID_F)) nhom = "MM";
    else if (market === "SG" && (has(MY_MARK) || has(MY_F))) nhom = "MY";
    else if (has(ID_F) || has(ID_M) || toks.some((t) => ID_SUFFIX.test(t) && t.length > 5)) nhom = "ID";
    else if (gulf && has(AF_MARK)) nhom = "AF"
    else if (has(NA_SURNAME) || has(NA_F) || has(NA_M) || toks.some((t) => NA_SUFFIX.test(t) && t.length > 6)) nhom = "NA";
    else if (has(AR_M) || has(AR_F) || toks.some((t) => /^(al|el|abdul|abd)$/.test(t) || /^al[a-z]{3,}$/.test(t) && gulf)) {
        nhom = gulf ? "AR" : market === "SG" ? "MY" : "ID";
    }
    // Đài: nhiều chị em Phi lấy chồng Đài ghi họ chồng (… Mae Chen) — dấu hiệu Phi thắng họ Hoa.
    else if (market === "TW" && (phSign || toks.slice(1).some((t) => SPANISH_END.test(t) && t.length > 4))) nhom = "PH";
    else if ((market === "SG" || market === "TW") && has(HOA_SURNAME)) nhom = "HOA";
    else if (phSign) nhom = "PH";
    // Còn lại: ở Đài, Sing, Nhật tên Latin không mang dấu hiệu nhóm nào gần như luôn là chị em Philippines (dân bản xứ viết
    // chữ Hán / kana, Indo, Mã, Ấn, Việt đã bắt ở trên). Vùng Vịnh nhiều người Ấn, Phi châu, Âu mang tên Latin — chỉ nhận
    // Philippines khi có họ kiểu Tây Ban Nha.
    else if (!gulf) nhom = "PH";
    else if (toks.slice(1).some((t) => SPANISH_END.test(t) && t.length > 4)) nhom = "PH";
    return { gioi, nhom };
}

// ═══════════════════════════════════════════════════════════════════
// Địa chỉ → khu vực + nơi nhận hàng
// ═══════════════════════════════════════════════════════════════════

export type Place = { khu_vuc: string | null; chi_tiet: string | null; noi_nhan: string | null };

// Singapore: 2 số đầu mã bưu chính → quận bưu chính (D1–D28) → vùng.
const SG_SECTORS: Record<number, string> = {
    1: "01 02 03 04 05 06", 2: "07 08", 3: "14 15 16", 4: "09 10", 5: "11 12 13", 6: "17", 7: "18 19", 8: "20 21", 9: "22 23", 10: "24 25 26 27",
    11: "28 29 30", 12: "31 32 33", 13: "34 35 36 37", 14: "38 39 40 41", 15: "42 43 44 45", 16: "46 47 48", 17: "49 50 81", 18: "51 52",
    19: "53 54 55 82", 20: "56 57", 21: "58 59", 22: "60 61 62 63 64", 23: "65 66 67 68", 24: "69 70 71", 25: "72 73", 26: "77 78", 27: "75 76", 28: "79 80",
};
const SG_SECTOR_DISTRICT: Record<string, number> = Object.fromEntries(
    Object.entries(SG_SECTORS).flatMap(([d, s]) => s.split(" ").map((x) => [x, Number(d)])));
const SG_DISTRICT_NAME: Record<number, string> = {
    1: "Raffles Place / Marina", 2: "Tanjong Pagar", 3: "Bukit Merah / Queenstown", 4: "Telok Blangah / Sentosa", 5: "Clementi / Pasir Panjang",
    6: "City Hall", 7: "Bugis / Beach Rd", 8: "Little India / Farrer Park", 9: "Orchard / River Valley", 10: "Bukit Timah / Holland / Tanglin",
    11: "Novena / Thomson", 12: "Toa Payoh / Balestier", 13: "Macpherson / Potong Pasir", 14: "Geylang / Eunos", 15: "Katong / Marine Parade",
    16: "Bedok / Upper East Coast", 17: "Changi / Loyang", 18: "Tampines / Pasir Ris", 19: "Hougang / Sengkang / Punggol", 20: "Bishan / Ang Mo Kio",
    21: "Upper Bukit Timah", 22: "Jurong / Boon Lay", 23: "Bukit Batok / Bukit Panjang / CCK", 24: "Lim Chu Kang / Tengah", 25: "Woodlands / Kranji",
    26: "Upper Thomson / Springleaf", 27: "Yishun / Sembawang", 28: "Seletar / Yio Chu Kang",
};
function sgRegion(d: number): string {
    if (d <= 13) return "Trung tâm";
    if (d <= 18) return "Phía Đông";
    if (d === 19 || d === 20 || d === 28) return "Đông Bắc";
    if (d <= 24) return "Phía Tây";
    return "Phía Bắc";
}
const SG_CONDO = /condo|condominium|residence|court|suites|heights|crest|collection|loft|arcadia|costa rhu|edelweiss|trellis|sky green|clear ?water|park view|parkview|villas/;
function sgHousing(a: string, pc: string): string {
    if (/lucky plaza|plaza singapura|nursing home|tech ?centre|studio|hospital|clinic|office|pte ltd/.test(a)) return "Gửi ra TTTM / chỗ làm";
    const m = a.match(/(?:blk|block|bk)\s*[-.:]?\s*(\d{1,4})/) || a.match(/^\s*#?\s*(\d{1,4})[a-z]?\b/);
    if (pc && m && Number(m[1]) % 1000 === Number(pc.slice(-3)) && !SG_CONDO.test(a)) return "Nhà HDB (nhà ở xã hội)";
    if (/\bhdb\b/.test(a)) return "Nhà HDB (nhà ở xã hội)";
    if (SG_CONDO.test(a) || /#\s*\d{1,2}\s*[-_ ]\s*\d{1,4}/.test(a)) return /\b(blk|block)\b/.test(a) && !SG_CONDO.test(a) ? "Nhà HDB (nhà ở xã hội)" : "Chung cư tư nhân (condo)";
    if (/\b(blk|block)\b/.test(a)) return "Nhà HDB (nhà ở xã hội)";
    return "Nhà đất / biệt thự";
}

// Đài Loan: huyện / thành phố trong địa chỉ (chữ Hán hoặc phiên âm).
const TW_CITIES: [RegExp, string, string][] = [
    [/台北市|臺北市|taipei city|\btaipei\b(?! county)/i, "Đài Bắc", "Bắc"], [/新北|new taipei/i, "Tân Bắc", "Bắc"], [/桃園|taoyuan/i, "Đào Viên", "Bắc"],
    [/基隆|keelung/i, "Cơ Long", "Bắc"], [/新竹|hsinchu/i, "Tân Trúc", "Bắc"], [/宜蘭|yilan/i, "Nghi Lan", "Bắc"],
    [/苗栗|miaoli/i, "Miêu Lật", "Trung"], [/台中|臺中|taichung/i, "Đài Trung", "Trung"], [/彰化|changhua/i, "Chương Hoá", "Trung"],
    [/南投|nantou/i, "Nam Đầu", "Trung"], [/雲林|yunlin/i, "Vân Lâm", "Trung"], [/嘉義|chiayi/i, "Gia Nghĩa", "Nam"],
    [/台南|臺南|tainan/i, "Đài Nam", "Nam"], [/高雄|kaohsiung/i, "Cao Hùng", "Nam"], [/屏東|pingtung/i, "Bình Đông", "Nam"],
    [/花蓮|hualien/i, "Hoa Liên", "Đông"], [/台東|臺東|taitung/i, "Đài Đông", "Đông"], [/澎湖|金門|連江|penghu|kinmen/i, "Đảo ngoài", "Đảo"],
];
function twPickup(a: string, ship: string): string {
    const s = `${ship} ${a}`.toLowerCase();
    if (/7-?eleven|7-?11|統一|7 eleven/.test(s)) return "Lấy ở 7-Eleven";
    if (/family ?mart|全家/.test(s)) return "Lấy ở FamilyMart";
    if (/hi-?life|萊爾富/.test(s)) return "Lấy ở Hi-Life";
    if (/\bok\b|ok mart|ok超商/.test(s)) return "Lấy ở OK Mart";
    if (/宅配|hct|新竹物流|黑貓|home|giao tận nhà|tận nhà/.test(s)) return "Giao tận nhà";
    return s.trim() ? "Giao tận nhà" : "Chưa rõ";
}

// Nhật: tỉnh (都道府県) — chữ Hán hoặc romaji — rồi vùng.
const JP_PREFS: [string, string, string][] = [
    ["北海道", "hokkaido", "Hokkaido"], ["青森", "aomori", "Tohoku"], ["岩手", "iwate", "Tohoku"], ["宮城", "miyagi", "Tohoku"], ["秋田", "akita", "Tohoku"],
    ["山形", "yamagata", "Tohoku"], ["福島", "fukushima", "Tohoku"], ["茨城", "ibaraki", "Kanto"], ["栃木", "tochigi", "Kanto"], ["群馬", "gunma", "Kanto"],
    ["埼玉", "saitama", "Kanto"], ["千葉", "chiba", "Kanto"], ["東京", "tokyo", "Kanto"], ["神奈川", "kanagawa", "Kanto"], ["新潟", "niigata", "Chubu"],
    ["富山", "toyama", "Chubu"], ["石川", "ishikawa", "Chubu"], ["福井", "fukui", "Chubu"], ["山梨", "yamanashi", "Chubu"], ["長野", "nagano", "Chubu"],
    ["岐阜", "gifu", "Chubu"], ["静岡", "shizuoka", "Chubu"], ["愛知", "aichi", "Chubu"], ["三重", "mie", "Kansai"], ["滋賀", "shiga", "Kansai"],
    ["京都", "kyoto", "Kansai"], ["大阪", "osaka", "Kansai"], ["兵庫", "hyogo", "Kansai"], ["奈良", "nara", "Kansai"], ["和歌山", "wakayama", "Kansai"],
    ["鳥取", "tottori", "Chugoku"], ["島根", "shimane", "Chugoku"], ["岡山", "okayama", "Chugoku"], ["広島", "hiroshima", "Chugoku"], ["山口", "yamaguchi", "Chugoku"],
    ["徳島", "tokushima", "Shikoku"], ["香川", "kagawa", "Shikoku"], ["愛媛", "ehime", "Shikoku"], ["高知", "kochi", "Shikoku"], ["福岡", "fukuoka", "Kyushu – Okinawa"],
    ["佐賀", "saga", "Kyushu – Okinawa"], ["長崎", "nagasaki", "Kyushu – Okinawa"], ["熊本", "kumamoto", "Kyushu – Okinawa"], ["大分", "oita", "Kyushu – Okinawa"],
    ["宮崎", "miyazaki", "Kyushu – Okinawa"], ["鹿児島", "kagoshima", "Kyushu – Okinawa"], ["沖縄", "okinawa", "Kyushu – Okinawa"],
];
const JP_APT = /マンション|アパート|団地|号室|ハイツ|コーポ|レジデンス|ハイム|メゾン|荘|棟|mansion|apartment|heights|apt|room|#\s*\d/i;

// UAE: tiểu vương quốc. Al Ain thuộc Abu Dhabi nhưng tách riêng vì xa hẳn thành phố.
const AE_EMIRATES: [RegExp, string][] = [
    [/al ?ain/i, "Al Ain"], [/abu ?dhabi|mussafah|musaffah|khalifa city|shakhbout|ruwais|madinat zayed|ghayathi|baniyas/i, "Abu Dhabi"],
    [/sharjah|shj/i, "Sharjah"], [/ajman/i, "Ajman"], [/ras ?al ?khaim|\brak\b/i, "Ras Al Khaimah"], [/fujairah|fujeirah|khor ?fakkan|dibba/i, "Fujairah"],
    [/umm ?al ?quwain|\buaq\b/i, "Umm Al Quwain"], [/dubai|dxb|jebel ali|deira|bur dubai|jumeirah|al quoz|al barsha|karama|satwa|marina/i, "Dubai"],
];
// Saudi: thành phố lớn.
const SA_CITIES: [RegExp, string][] = [
    [/riyadh|riyad|الرياض/i, "Riyadh"], [/jeddah|jiddah|jedda|جدة/i, "Jeddah"], [/makkah|mecca|makka|مكة/i, "Mecca"], [/madinah|medina|madina|المدينة/i, "Medina"],
    [/dammam|الدمام/i, "Dammam"], [/khobar|الخبر/i, "Khobar"], [/dhahran|الظهران/i, "Dhahran"], [/jubail|الجبيل/i, "Jubail"],
    [/ahsa|hofuf|hafuf|mubarraz|الأحساء/i, "Al Ahsa"], [/qatif|القطيف/i, "Qatif"], [/taif|الطائف/i, "Taif"], [/tabuk|تبوك/i, "Tabuk"],
    [/abha|أبها|khamis|خميس/i, "Abha – Khamis Mushait"], [/najran|نجران/i, "Najran"], [/jazan|jizan|gizan|جازان/i, "Jazan"], [/hail|حائل/i, "Hail"],
    [/buraid|qassim|unaizah|القصيم|بريدة/i, "Qassim"], [/yanbu|ينبع/i, "Yanbu"], [/hafr al ?batin|حفر الباطن/i, "Hafr Al Batin"], [/al ?kharj|الخرج/i, "Al Kharj"],
];
function gulfPlace(a: string): string {
    const s = a.toLowerCase();
    if (/labou?r camp|\bcamp\b|accommodation|accomodation|staff housing|sakan/.test(s)) return "Khu trại / nhà tập thể công nhân";
    if (/hospital|clinic|medical|restaurant|cafe|cafeteria|office|company|\bco\.|l\.?l\.?c|trading|hotel|mall|supermarket|hypermarket|school|university|bank|store|shop|salon|pharmacy|catering|factory|warehouse|workshop|showroom|properties/.test(s)) return "Chỗ làm (công ty, bệnh viện, cửa hàng…)";
    if (/\bvilla\b|\bhouse\b|\bhome\b|compound|palace|majlis|بيت|فيلا/.test(s)) return "Villa / nhà riêng";
    if (/\bflat\b|apartment|\bapt\b|tower|building|\bbldg\b|blding|\broom\b|\bunit\b|floor|residence|شقة/.test(s)) return "Căn hộ / toà nhà";
    return "Chưa rõ";
}

// Việt Nam: tỉnh → miền (tên tỉnh cũ 63 và tên sau sáp nhập 07/2025).
const VN_NORTH = /ha noi|hai phong|quang ninh|bac ninh|bac giang|hai duong|hung yen|vinh phuc|thai binh|nam dinh|ha nam|ninh binh|phu tho|thai nguyen|bac kan|cao bang|lang son|tuyen quang|ha giang|lao cai|yen bai|lai chau|dien bien|son la|hoa binh/;
const VN_CENTRAL = /thanh hoa|nghe an|ha tinh|quang binh|quang tri|thua thien|hue|da nang|quang nam|quang ngai|binh dinh|phu yen|khanh hoa|ninh thuan|binh thuan|kon tum|gia lai|dak lak|dak nong|lam dong/;
const VN_SOUTH = /ho chi minh|hcm|sai gon|binh duong|dong nai|ba ria|vung tau|tay ninh|binh phuoc|long an|tien giang|ben tre|vinh long|tra vinh|dong thap|an giang|kien giang|can tho|hau giang|soc trang|bac lieu|ca mau/;
const vnRegion = (p: string) => (VN_NORTH.test(p) ? "Miền Bắc" : VN_CENTRAL.test(p) ? "Miền Trung" : VN_SOUTH.test(p) ? "Miền Nam" : null);

export type AddressInput = { address?: string | null; province?: string | null; district?: string | null; ship_method?: string | null };

/** Khu vực (vùng lớn), chi tiết (quận / tỉnh / thành phố) và nơi nhận hàng — theo cách ghi địa chỉ của từng nước. */
export function placeOf(market: string, x: AddressInput): Place {
    const addr = String(x.address || "").replace(/\s+/g, " ").trim();
    const prov = String(x.province || "").trim();
    const a = addr.toLowerCase();
    switch (market) {
        case "SG": {
            const pc = (addr.match(/\b(\d{6})\b/) || [])[1] || "";
            const d = pc ? SG_SECTOR_DISTRICT[pc.slice(0, 2)] : undefined;
            return { khu_vuc: d ? sgRegion(d) : null, chi_tiet: d ? SG_DISTRICT_NAME[d] : null, noi_nhan: addr ? sgHousing(a, pc) : null };
        }
        case "TW": {
            const c = TW_CITIES.find(([re]) => re.test(addr) || re.test(prov));
            return { khu_vuc: c ? `Miền ${c[2]}` : null, chi_tiet: c ? c[1] : null, noi_nhan: twPickup(addr, String(x.ship_method || "")) };
        }
        case "JP": {
            const f = fold(`${prov} ${addr}`);
            const p = JP_PREFS.find(([kanji, romaji]) => addr.includes(kanji) || prov.includes(kanji) || new RegExp(`\\b${romaji}\\b`).test(f));
            return { khu_vuc: p ? p[2] : null, chi_tiet: p ? p[0] + (p[0] === "北海道" ? "" : p[0] === "東京" ? "都" : p[0] === "大阪" || p[0] === "京都" ? "府" : "県") : null, noi_nhan: addr ? (JP_APT.test(addr) ? "Chung cư / căn hộ" : "Nhà riêng") : null };
        }
        case "AE": case "AEL": {
            const e = AE_EMIRATES.find(([re]) => re.test(prov)) || AE_EMIRATES.find(([re]) => re.test(addr));
            return { khu_vuc: e ? e[1] : null, chi_tiet: e ? e[1] : null, noi_nhan: addr ? gulfPlace(addr) : null };
        }
        case "SA": {
            const c = SA_CITIES.find(([re]) => re.test(prov)) || SA_CITIES.find(([re]) => re.test(addr));
            return { khu_vuc: c ? c[1] : null, chi_tiet: c ? c[1] : null, noi_nhan: addr ? gulfPlace(addr) : null };
        }
        case "VN": {
            const p = prov || (addr.split(",").pop() || "").trim();
            return { khu_vuc: p ? vnRegion(fold(p)) : null, chi_tiet: p || null, noi_nhan: null };
        }
        default:
            return { khu_vuc: prov || null, chi_tiet: prov || null, noi_nhan: null };
    }
}

// ═══════════════════════════════════════════════════════════════════
// Giờ theo nước
// ═══════════════════════════════════════════════════════════════════

/** Múi giờ nơi khách sống — để đọc giờ khách đặt. Địa lý, không phải luật kinh doanh, nên ghi ở đây. */
export const MARKET_TZ: Record<string, string> = {
    TW: "Asia/Taipei", SG: "Asia/Singapore", JP: "Asia/Tokyo", AE: "Asia/Dubai", AEL: "Asia/Dubai", SA: "Asia/Riyadh", VN: "Asia/Ho_Chi_Minh",
};
const WD = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
/** inserted_at của POS (giờ UTC, không ghi múi) → giờ + thứ ở nước khách. */
export function localClock(insertedAtUtc: string | null | undefined, market: string): { hour: number; wd: string } | null {
    if (!insertedAtUtc) return null;
    const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(insertedAtUtc) ? insertedAtUtc : `${insertedAtUtc.replace(" ", "T")}Z`;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: MARKET_TZ[market] || "Asia/Ho_Chi_Minh", hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(d);
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    const wdEn = parts.find((p) => p.type === "weekday")?.value || "";
    const idx = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wdEn);
    return Number.isFinite(hour) && idx >= 0 ? { hour, wd: WD[idx] } : null;
}

// ═══════════════════════════════════════════════════════════════════
// Gom số
// ═══════════════════════════════════════════════════════════════════

export type Outcome = "giao" | "hoan" | "hong" | "dang_di" | "chua_di";
const OUTCOME_OF: Record<DeliveryStage, Outcome | null> = {
    da_nhan: "giao", hoan: "hoan", giao_hut: "hong", su_co: "hong",
    dang_giao: "dang_di", cho_lay: "dang_di", dang_di: "dang_di",
    da_len_don: "chua_di", chua_gui: "chua_di",
    chua_xac_nhan: null, huy: null,
};
export const outcomeOf = (s: DeliveryStage | null | undefined): Outcome | null => (s ? OUTCOME_OF[s] ?? null : null);
/** Trạng thái POS (vw_orders_std.status_category) khi đơn chưa nối được sổ vận đơn. */
export function outcomeFromPos(cat?: string | null): Outcome {
    switch (String(cat || "").toUpperCase()) {
        case "GIAO_THANH_CONG": return "giao";
        case "DON_HOAN": return "hoan";
        case "DANG_GIAO": return "dang_di";
        default: return "chua_di";
    }
}

export type Channel = "ldp" | "inbox";
export type PortraitOrder = {
    /** Khoá khách = mấy số cuối SĐT; rỗng thì đơn vẫn đếm nhưng không vào phần khách quay lại. */
    khach: string;
    name: string;
    day: string;               // YYYY-MM-DD
    inserted_at: string | null;
    kenh: Channel;
    tiktok?: boolean;
    address?: string | null; province?: string | null; district?: string | null; ship_method?: string | null;
    products: { sp: string; ten: string }[];
    cod_local: number;
    vnd: number;
    outcome: Outcome;
};

export type Bucket = { key: string; label: string; don: number; giao: number; co_ket_qua: number; ti_le_giao: number | null; vnd: number };
type Acc = { label: string; don: number; giao: number; done: number; vnd: number };
class Tally {
    private m = new Map<string, Acc>();
    add(key: string, label: string, o: PortraitOrder) {
        let a = this.m.get(key);
        if (!a) this.m.set(key, a = { label, don: 0, giao: 0, done: 0, vnd: 0 });
        a.don++; a.vnd += o.vnd;
        if (o.outcome === "giao") { a.giao++; a.done++; } else if (o.outcome === "hoan" || o.outcome === "hong") a.done++;
    }
    rows(order?: string[]): Bucket[] {
        const out = [...this.m.entries()].map(([key, a]) => ({
            key, label: a.label, don: a.don, giao: a.giao, co_ket_qua: a.done, ti_le_giao: a.done ? a.giao / a.done : null, vnd: a.vnd,
        }));
        if (order) return out.sort((x, y) => order.indexOf(x.key) - order.indexOf(y.key));
        // "Chưa rõ" luôn đứng cuối — không để nó tranh hạng nhất.
        return out.sort((x, y) => Number(x.key === "?") - Number(y.key === "?") || y.don - x.don || x.label.localeCompare(y.label, "vi"));
    }
}

export const HOUR_BANDS: { key: string; label: string; from: number; to: number }[] = [
    { key: "0-6", label: "0–6h", from: 0, to: 6 }, { key: "6-10", label: "6–10h", from: 6, to: 10 }, { key: "10-14", label: "10–14h", from: 10, to: 14 },
    { key: "14-18", label: "14–18h", from: 14, to: 18 }, { key: "18-21", label: "18–21h", from: 18, to: 21 }, { key: "21-24", label: "21–24h", from: 21, to: 24 },
];
const bandOf = (h: number) => HOUR_BANDS.find((b) => h >= b.from && h < b.to)!.key;

export type Repeat = {
    /** Khách có từ 2 đơn trở lên (tính trên mọi đơn của nước, không chỉ khoảng ngày đang chọn). */
    khach_lap: number; khach: number; don_cua_khach_lap: number;
    /** Số ngày từ đơn đầu tới đơn thứ hai, trung vị. */
    cach_ngay_trung_vi: number | null;
    /** Trong số khách quay lại có biết hàng hai lần: bao nhiêu lần sau mua món KHÁC lần đầu. */
    mon_khac: number; co_hang_hai_lan: number;
    /** Đơn cùng khách đặt cách đơn trước dưới TRUNG_NGAY ngày: đặt trùng / đặt lại ngay — không coi là quay lại. */
    don_trung: number;
};
/** Hai đơn của một khách cách nhau dưới ngần này ngày là một lần mua (bấm gửi hai lần, sale tạo lại đơn). */
export const TRUNG_NGAY = 3;

export type Portrait = {
    tong: {
        don: number; khach: number; vnd: number; cod_local: number;
        giao: number; co_ket_qua: number; ti_le_giao: number | null;
        don_ldp: number; don_inbox: number; don_tiktok: number;
        nu: number; nam: number; chua_ro_gioi: number;
    };
    gioi: Bucket[];
    nhom: Bucket[];
    /** Nhóm khách và giới tính tách theo kênh: [inbox, ldp]. */
    nhom_kenh: { key: string; label: string; inbox: number; ldp: number }[];
    gioi_kenh: { key: string; label: string; inbox: number; ldp: number }[];
    khu_vuc: Bucket[];
    chi_tiet: Bucket[];
    noi_nhan: Bucket[];
    san_pham: Bucket[];
    muc_gia: Bucket[];
    /**
     * Giờ, thứ của MỌI đơn POS, tách theo kênh (23/12/2026 — riêng landing page thì nhiều nước quá ít đơn). Đơn landing page là
     * lúc khách bấm gửi; đơn inbox là lúc sale tạo đơn trên POS, không phải lúc khách nhắn.
     */
    gio: { key: string; label: string; inbox: number; ldp: number }[];
    thu: { key: string; label: string; inbox: number; ldp: number }[];
    /** Giờ của riêng đơn landing page, chia theo nhóm khách lớn nhất / còn lại. */
    gio_ldp: { key: string; label: string; nhom_chinh: number; con_lai: number }[];
    nhom_chinh: { key: string; label: string } | null;
    mua_lai: Repeat;
    /** Mỗi đơn đã đoán: dùng ở chỗ khác thì đừng tính lại. Không chứa tên, SĐT. */
};

const median = (xs: number[]): number | null => {
    if (!xs.length) return null;
    const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};

/**
 * @param orders     đơn trong khoảng ngày đang chọn (đã bỏ huỷ, nháp)
 * @param history    MỌI đơn của nước (cho phần khách quay lại) — bỏ trống thì dùng `orders`
 */
export function buildPortrait(market: string, orders: PortraitOrder[], history?: PortraitOrder[]): Portrait {
    const gioi = new Tally(), nhom = new Tally(), kv = new Tally(), ct = new Tally(), nn = new Tally(), sp = new Tally(), gia = new Tally();
    const nhomKenh = new Map<string, { label: string; inbox: number; ldp: number }>();
    const gioiKenh = new Map<string, { label: string; inbox: number; ldp: number }>();
    const khach = new Set<string>();
    let giao = 0, done = 0, vnd = 0, cod = 0, ldp = 0, tiktok = 0, nu = 0, nam = 0;
    const guesses = orders.map((o) => guessName(market, o.name));

    orders.forEach((o, i) => {
        const g = guesses[i];
        if (o.khach) khach.add(o.khach);
        vnd += o.vnd; cod += o.cod_local;
        if (o.outcome === "giao") { giao++; done++; } else if (o.outcome === "hoan" || o.outcome === "hong") done++;
        if (o.kenh === "ldp") ldp++;
        if (o.tiktok) tiktok++;
        if (g.gioi === "nu") nu++; else if (g.gioi === "nam") nam++;

        gioi.add(g.gioi, GENDER_LABEL[g.gioi], o);
        nhom.add(g.nhom, groupLabel(g.nhom, market), o);
        for (const [m, key, label] of [[nhomKenh, g.nhom, groupLabel(g.nhom, market)], [gioiKenh, g.gioi, GENDER_LABEL[g.gioi]]] as const) {
            let e = m.get(key);
            if (!e) m.set(key, e = { label, inbox: 0, ldp: 0 });
            e[o.kenh]++;
        }
        const p = placeOf(market, o);
        kv.add(p.khu_vuc || "?", p.khu_vuc || "Chưa rõ", o);
        ct.add(p.chi_tiet || "?", p.chi_tiet || "Chưa rõ", o);
        if (p.noi_nhan) nn.add(p.noi_nhan === "Chưa rõ" ? "?" : p.noi_nhan, p.noi_nhan, o);
        const seen = new Set<string>();
        for (const x of o.products) if (!seen.has(x.sp)) { seen.add(x.sp); sp.add(x.sp, x.ten, o); }
        if (!o.products.length) sp.add("?", "Chưa rõ hàng", o);
        if (o.cod_local > 0) { const k = String(Math.round(o.cod_local)); gia.add(k, k, o); }
    });

    // Nhóm khách lớn nhất (đã biết) — giờ đặt chia "nhóm này / còn lại".
    const nhomRows = nhom.rows();
    const top = nhomRows.find((r) => r.key !== "?") || null;
    const gioLdp = HOUR_BANDS.map((b) => ({ key: b.key, label: b.label, nhom_chinh: 0, con_lai: 0 }));
    const gio = HOUR_BANDS.map((b) => ({ key: b.key, label: b.label, inbox: 0, ldp: 0 }));
    const thu = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((k) => ({ key: k, label: k, inbox: 0, ldp: 0 }));
    orders.forEach((o, i) => {
        const c = localClock(o.inserted_at, market);
        if (!c) return;
        const band = bandOf(c.hour);
        gio.find((b) => b.key === band)![o.kenh]++;
        thu.find((d) => d.key === c.wd)![o.kenh]++;
        if (o.kenh === "ldp") {
            const row = gioLdp.find((b) => b.key === band)!;
            if (top && guesses[i].nhom === top.key) row.nhom_chinh++; else row.con_lai++;
        }
    });

    // Khách quay lại: gom mọi đơn theo khách, xếp theo ngày; đơn cách lần mua trước dưới TRUNG_NGAY ngày gộp vào lần đó.
    const byCustomer = new Map<string, PortraitOrder[]>();
    for (const o of history || orders) {
        if (!o.khach) continue;
        const l = byCustomer.get(o.khach);
        if (l) l.push(o); else byCustomer.set(o.khach, [o]);
    }
    let lap = 0, donLap = 0, monKhac = 0, coHang = 0, trung = 0;
    const gaps: number[] = [];
    const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
    for (const list of byCustomer.values()) {
        list.sort((a, b) => a.day.localeCompare(b.day));
        const visits: { day: string; sp: Set<string>; n: number }[] = [];
        for (const o of list) {
            const v = visits[visits.length - 1];
            if (v && dayDiff(v.day, o.day) < TRUNG_NGAY) { trung++; v.n++; o.products.forEach((x) => v.sp.add(x.sp)); continue; }
            visits.push({ day: o.day, sp: new Set(o.products.map((x) => x.sp)), n: 1 });
        }
        if (visits.length < 2) continue;
        lap++; donLap += visits.reduce((s2, v) => s2 + v.n, 0);
        gaps.push(dayDiff(visits[0].day, visits[1].day));
        const [a, b] = visits;
        if (a.sp.size && b.sp.size) { coHang++; if ([...b.sp].some((x) => !a.sp.has(x))) monKhac++; }
    }

    // Mức giá: 6 mức nhiều đơn nhất, còn lại gộp.
    const giaRows = gia.rows();
    const giaTop = giaRows.slice(0, 6);
    if (giaRows.length > 6) {
        const rest = giaRows.slice(6);
        const d = rest.reduce((s, r) => s + r.co_ket_qua, 0), gg = rest.reduce((s, r) => s + r.giao, 0);
        giaTop.push({ key: "khac", label: "Mức khác", don: rest.reduce((s, r) => s + r.don, 0), giao: gg, co_ket_qua: d, ti_le_giao: d ? gg / d : null, vnd: rest.reduce((s, r) => s + r.vnd, 0) });
    }
    const kenhRows = (m: Map<string, { label: string; inbox: number; ldp: number }>, order: string[]) =>
        [...m.entries()].map(([key, v]) => ({ key, ...v }))
            .sort((x, y) => Number(x.key === "?") - Number(y.key === "?") || (order.indexOf(x.key) - order.indexOf(y.key)) || (y.inbox + y.ldp) - (x.inbox + x.ldp));

    return {
        tong: {
            don: orders.length, khach: khach.size, vnd, cod_local: cod, giao, co_ket_qua: done, ti_le_giao: done ? giao / done : null,
            don_ldp: ldp, don_inbox: orders.length - ldp, don_tiktok: tiktok, nu, nam, chua_ro_gioi: orders.length - nu - nam,
        },
        gioi: gioi.rows(["nu", "nam", "?"]),
        nhom: nhomRows,
        nhom_kenh: kenhRows(nhomKenh, nhomRows.map((r) => r.key)),
        gioi_kenh: kenhRows(gioiKenh, ["nu", "nam", "?"]),
        khu_vuc: kv.rows(),
        chi_tiet: ct.rows().slice(0, 12),
        noi_nhan: nn.rows(),
        san_pham: sp.rows().slice(0, 10),
        muc_gia: giaTop,
        gio, thu, gio_ldp: gioLdp,
        nhom_chinh: top && { key: top.key, label: top.label },
        mua_lai: {
            khach_lap: lap, khach: byCustomer.size, don_cua_khach_lap: donLap,
            cach_ngay_trung_vi: median(gaps), mon_khac: monKhac, co_hang_hai_lan: coHang, don_trung: trung,
        },
    };
}

// ═══════════════════════════════════════════════════════════════════
// Tuổi × giới tính từ Meta
// ═══════════════════════════════════════════════════════════════════

export const AGE_BANDS = ["18-24", "25-34", "35-44", "45-54", "55-64", "65+"] as const;
export type MetaRow = { age: string; gender: string; spend: number; messages: number; purchases: number };
export type AgeRow = { age: string; spend: number; messages: number; purchases: number; nu: number; nam: number };
export type MetaDemographics = {
    /** Kết quả dùng để chia tuổi: lượt mua nếu camp của nước chủ yếu là landing page, không thì tin nhắn. */
    ket_qua: "purchases" | "messages";
    tong: { spend: number; messages: number; purchases: number; nu: number; nam: number };
    tuoi: AgeRow[];
};

/** Gộp các dòng Meta (camp × tuổi × giới) thành bảng theo tuổi; nữ / nam đếm bằng `ket_qua`. */
export function buildDemographics(rows: MetaRow[]): MetaDemographics {
    const tong = { spend: 0, messages: 0, purchases: 0, nu: 0, nam: 0 };
    for (const r of rows) { tong.spend += r.spend; tong.messages += r.messages; tong.purchases += r.purchases; }
    const ket_qua: MetaDemographics["ket_qua"] = tong.purchases >= tong.messages ? "purchases" : "messages";
    const tuoi: AgeRow[] = AGE_BANDS.map((age) => ({ age, spend: 0, messages: 0, purchases: 0, nu: 0, nam: 0 }));
    for (const r of rows) {
        const t = tuoi.find((x) => x.age === r.age);
        if (!t) continue;
        t.spend += r.spend; t.messages += r.messages; t.purchases += r.purchases;
        const k = r[ket_qua];
        if (r.gender === "female") { t.nu += k; tong.nu += k; } else if (r.gender === "male") { t.nam += k; tong.nam += k; }
    }
    return { ket_qua, tong, tuoi };
}
