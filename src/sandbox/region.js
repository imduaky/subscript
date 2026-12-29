/**
 * Pure JavaScript ISO 3166-1 country/region utilities & proxy node region detector.
 *
 * Intentionally has ZERO Node.js built-in imports so it can be bundled directly
 * into the `isolated-vm` sandbox library bundle.
 */

// Complete ISO 3166-1 official entries: [cca2, cca3, enName, zhName]
const RAW_REGIONS = [
  ['AD', 'AND', 'Andorra', '安道尔'],
  ['AE', 'ARE', 'United Arab Emirates', '阿联酋'],
  ['AF', 'AFG', 'Afghanistan', '阿富汗'],
  ['AG', 'ATG', 'Antigua and Barbuda', '安提瓜和巴布达'],
  ['AI', 'AIA', 'Anguilla', '安圭拉'],
  ['AL', 'ALB', 'Albania', '阿尔巴尼亚'],
  ['AM', 'ARM', 'Armenia', '亚美尼亚'],
  ['AO', 'AGO', 'Angola', '安哥拉'],
  ['AQ', 'ATA', 'Antarctica', '南极洲'],
  ['AR', 'ARG', 'Argentina', '阿根廷'],
  ['AS', 'ASM', 'American Samoa', '美属萨摩亚'],
  ['AT', 'AUT', 'Austria', '奥地利'],
  ['AU', 'AUS', 'Australia', '澳大利亚'],
  ['AW', 'ABW', 'Aruba', '阿鲁巴'],
  ['AX', 'ALA', 'Åland Islands', '奥兰群岛'],
  ['AZ', 'AZE', 'Azerbaijan', '阿塞拜疆'],
  ['BA', 'BIH', 'Bosnia and Herzegovina', '波黑'],
  ['BB', 'BRB', 'Barbados', '巴巴多斯'],
  ['BD', 'BGD', 'Bangladesh', '孟加拉国'],
  ['BE', 'BEL', 'Belgium', '比利时'],
  ['BF', 'BFA', 'Burkina Faso', '布基纳法索'],
  ['BG', 'BGR', 'Bulgaria', '保加利亚'],
  ['BH', 'BHR', 'Bahrain', '巴林'],
  ['BI', 'BDI', 'Burundi', '布隆迪'],
  ['BJ', 'BEN', 'Benin', '贝宁'],
  ['BL', 'BLM', 'Saint Barthélemy', '圣巴泰勒米'],
  ['BM', 'BMU', 'Bermuda', '百慕大'],
  ['BN', 'BRN', 'Brunei', '文莱'],
  ['BO', 'BOL', 'Bolivia', '玻利维亚'],
  ['BQ', 'BES', 'Bonaire, Sint Eustatius and Saba', '荷兰加勒比区'],
  ['BR', 'BRA', 'Brazil', '巴西'],
  ['BS', 'BHS', 'Bahamas', '巴哈马'],
  ['BT', 'BTN', 'Bhutan', '不丹'],
  ['BV', 'BVT', 'Bouvet Island', '布韦岛'],
  ['BW', 'BWA', 'Botswana', '博茨瓦纳'],
  ['BY', 'BLR', 'Belarus', '白俄罗斯'],
  ['BZ', 'BLZ', 'Belize', '伯利兹'],
  ['CA', 'CAN', 'Canada', '加拿大'],
  ['CC', 'CCK', 'Cocos (Keeling) Islands', '科科斯群岛'],
  ['CD', 'COD', 'DR Congo', '刚果（金）'],
  ['CF', 'CAF', 'Central African Republic', '中非'],
  ['CG', 'COG', 'Republic of the Congo', '刚果（布）'],
  ['CH', 'CHE', 'Switzerland', '瑞士'],
  ['CI', 'CIV', "Côte d'Ivoire", '科特迪瓦'],
  ['CK', 'COK', 'Cook Islands', '库克群岛'],
  ['CL', 'CHL', 'Chile', '智利'],
  ['CM', 'CMR', 'Cameroon', '喀麦隆'],
  ['CN', 'CHN', 'China', '中国'],
  ['CO', 'COL', 'Colombia', '哥伦比亚'],
  ['CR', 'CRI', 'Costa Rica', '哥斯达黎加'],
  ['CU', 'CUB', 'Cuba', '古巴'],
  ['CV', 'CPV', 'Cabo Verde', '佛得角'],
  ['CW', 'CUW', 'Curaçao', '库拉索'],
  ['CX', 'CXR', 'Christmas Island', '圣诞岛'],
  ['CY', 'CYP', 'Cyprus', '塞浦路斯'],
  ['CZ', 'CZE', 'Czechia', '捷克'],
  ['DE', 'DEU', 'Germany', '德国'],
  ['DJ', 'DJI', 'Djibouti', '吉布提'],
  ['DK', 'DNK', 'Denmark', '丹麦'],
  ['DM', 'DMA', 'Dominica', '多米尼克'],
  ['DO', 'DOM', 'Dominican Republic', '多米尼加'],
  ['DZ', 'DZA', 'Algeria', '阿尔及利亚'],
  ['EC', 'ECU', 'Ecuador', '厄瓜多尔'],
  ['EE', 'EST', 'Estonia', '爱沙尼亚'],
  ['EG', 'EGY', 'Egypt', '埃及'],
  ['EH', 'ESH', 'Western Sahara', '西撒哈拉'],
  ['ER', 'ERI', 'Eritrea', '厄立特里亚'],
  ['ES', 'ESP', 'Spain', '西班牙'],
  ['ET', 'ETH', 'Ethiopia', '埃塞俄比亚'],
  ['FI', 'FIN', 'Finland', '芬兰'],
  ['FJ', 'FJI', 'Fiji', '斐济'],
  ['FK', 'FLK', 'Falkland Islands', '福克兰群岛'],
  ['FM', 'FSM', 'Micronesia', '密克罗尼西亚'],
  ['FO', 'FRO', 'Faroe Islands', '法罗群岛'],
  ['FR', 'FRA', 'France', '法国'],
  ['GA', 'GAB', 'Gabon', '加蓬'],
  ['GB', 'GBR', 'United Kingdom', '英国'],
  ['GD', 'GRD', 'Grenada', '格林纳达'],
  ['GE', 'GEO', 'Georgia', '格鲁吉亚'],
  ['GF', 'GUF', 'French Guiana', '法属圭亚那'],
  ['GG', 'GGY', 'Guernsey', '根西'],
  ['GH', 'GHA', 'Ghana', '加纳'],
  ['GI', 'GIB', 'Gibraltar', '直布罗陀'],
  ['GL', 'GRL', 'Greenland', '格陵兰'],
  ['GM', 'GMB', 'Gambia', '冈比亚'],
  ['GN', 'GIN', 'Guinea', '几内亚'],
  ['GP', 'GLP', 'Guadeloupe', '瓜德罗普'],
  ['GQ', 'GNQ', 'Equatorial Guinea', '赤道几内亚'],
  ['GR', 'GRC', 'Greece', '希腊'],
  ['GS', 'SGS', 'South Georgia and the South Sandwich Islands', '南乔治亚和南桑威奇群岛'],
  ['GT', 'GTM', 'Guatemala', '危地马拉'],
  ['GU', 'GUM', 'Guam', '关岛'],
  ['GW', 'GNB', 'Guinea-Bissau', '几内亚比绍'],
  ['GY', 'GUY', 'Guyana', '圭亚那'],
  ['HK', 'HKG', 'Hong Kong', '香港'],
  ['HM', 'HMD', 'Heard Island and McDonald Islands', '赫德岛和麦克唐纳群岛'],
  ['HN', 'HND', 'Honduras', '洪都拉斯'],
  ['HR', 'HRV', 'Croatia', '克罗地亚'],
  ['HT', 'HTI', 'Haiti', '海地'],
  ['HU', 'HUN', 'Hungary', '匈牙利'],
  ['ID', 'IDN', 'Indonesia', '印度尼西亚'],
  ['IE', 'IRL', 'Ireland', '爱尔兰'],
  ['IL', 'ISR', 'Israel', '以色列'],
  ['IM', 'IMN', 'Isle of Man', '马恩岛'],
  ['IN', 'IND', 'India', '印度'],
  ['IO', 'IOT', 'British Indian Ocean Territory', '英属印度洋领地'],
  ['IQ', 'IRQ', 'Iraq', '伊拉克'],
  ['IR', 'IRN', 'Iran', '伊朗'],
  ['IS', 'ISL', 'Iceland', '冰岛'],
  ['IT', 'ITA', 'Italy', '意大利'],
  ['JE', 'JEY', 'Jersey', '泽西'],
  ['JM', 'JAM', 'Jamaica', '牙买加'],
  ['JO', 'JOR', 'Jordan', '约旦'],
  ['JP', 'JPN', 'Japan', '日本'],
  ['KE', 'KEN', 'Kenya', '肯尼亚'],
  ['KG', 'KGZ', 'Kyrgyzstan', '吉尔吉斯斯坦'],
  ['KH', 'KHM', 'Cambodia', '柬埔寨'],
  ['KI', 'KIR', 'Kiribati', '基里巴斯'],
  ['KM', 'COM', 'Comoros', '科摩罗'],
  ['KN', 'KNA', 'Saint Kitts and Nevis', '圣基茨和尼维斯'],
  ['KP', 'PRK', 'North Korea', '朝鲜'],
  ['KR', 'KOR', 'South Korea', '韩国'],
  ['KW', 'KWT', 'Kuwait', '科威特'],
  ['KY', 'CYM', 'Cayman Islands', '开曼群岛'],
  ['KZ', 'KAZ', 'Kazakhstan', '哈萨克斯坦'],
  ['LA', 'LAO', 'Laos', '老挝'],
  ['LB', 'LBN', 'Lebanon', '黎巴嫩'],
  ['LC', 'LCA', 'Saint Lucia', '圣卢西亚'],
  ['LI', 'LIE', 'Liechtenstein', '列支敦士登'],
  ['LK', 'LKA', 'Sri Lanka', '斯里兰卡'],
  ['LR', 'LBR', 'Liberia', '利比里亚'],
  ['LS', 'LSO', 'Lesotho', '莱索托'],
  ['LT', 'LTU', 'Lithuania', '立陶宛'],
  ['LU', 'LUX', 'Luxembourg', '卢森堡'],
  ['LV', 'LVA', 'Latvia', '拉脱维亚'],
  ['LY', 'LBY', 'Libya', '利比亚'],
  ['MA', 'MAR', 'Morocco', '摩洛哥'],
  ['MC', 'MCO', 'Monaco', '摩纳哥'],
  ['MD', 'MDA', 'Moldova', '摩尔多瓦'],
  ['ME', 'MNE', 'Montenegro', '黑山'],
  ['MF', 'MAF', 'Saint Martin', '法属圣马丁'],
  ['MG', 'MDG', 'Madagascar', '马达加斯加'],
  ['MH', 'MHL', 'Marshall Islands', '马绍尔群岛'],
  ['MK', 'MKD', 'North Macedonia', '北马其顿'],
  ['ML', 'MLI', 'Mali', '马里'],
  ['MM', 'MMR', 'Myanmar', '缅甸'],
  ['MN', 'MNG', 'Mongolia', '蒙古'],
  ['MO', 'MAC', 'Macao', '澳门'],
  ['MP', 'MNP', 'Northern Mariana Islands', '北马里亚纳群岛'],
  ['MQ', 'MTQ', 'Martinique', '马提尼克'],
  ['MR', 'MRT', 'Mauritania', '毛里塔尼亚'],
  ['MS', 'MSR', 'Montserrat', '蒙特塞拉特'],
  ['MT', 'MLT', 'Malta', '马耳他'],
  ['MU', 'MUS', 'Mauritius', '毛里求斯'],
  ['MV', 'MDV', 'Maldives', '马尔代夫'],
  ['MW', 'MWI', 'Malawi', '马拉维'],
  ['MX', 'MEX', 'Mexico', '墨西哥'],
  ['MY', 'MYS', 'Malaysia', '马来西亚'],
  ['MZ', 'MOZ', 'Mozambique', '莫桑比克'],
  ['NA', 'NAM', 'Namibia', '纳米比亚'],
  ['NC', 'NCL', 'New Caledonia', '新喀里多尼亚'],
  ['NE', 'NER', 'Niger', '尼日尔'],
  ['NF', 'NFK', 'Norfolk Island', '诺福克岛'],
  ['NG', 'NGA', 'Nigeria', '尼日利亚'],
  ['NI', 'NIC', 'Nicaragua', '尼加拉瓜'],
  ['NL', 'NLD', 'Netherlands', '荷兰'],
  ['NO', 'NOR', 'Norway', '挪威'],
  ['NP', 'NPL', 'Nepal', '尼泊尔'],
  ['NR', 'NRU', 'Nauru', '瑙鲁'],
  ['NU', 'NIU', 'Niue', '纽埃'],
  ['NZ', 'NZL', 'New Zealand', '新西兰'],
  ['OM', 'OMN', 'Oman', '阿曼'],
  ['PA', 'PAN', 'Panama', '巴拿马'],
  ['PE', 'PER', 'Peru', '秘鲁'],
  ['PF', 'PYF', 'French Polynesia', '法属波利尼西亚'],
  ['PG', 'PNG', 'Papua New Guinea', '巴布亚新几内亚'],
  ['PH', 'PHL', 'Philippines', '菲律宾'],
  ['PK', 'PAK', 'Pakistan', '巴基斯坦'],
  ['PL', 'POL', 'Poland', '波兰'],
  ['PM', 'SPM', 'Saint Pierre and Miquelon', '圣皮埃尔和密克隆'],
  ['PN', 'PCN', 'Pitcairn', '皮特凯恩群岛'],
  ['PR', 'PRI', 'Puerto Rico', '波多黎各'],
  ['PS', 'PSE', 'Palestine', '巴勒斯坦'],
  ['PT', 'PRT', 'Portugal', '葡萄牙'],
  ['PW', 'PLW', 'Palau', '帕劳'],
  ['PY', 'PRY', 'Paraguay', '巴拉圭'],
  ['QA', 'QAT', 'Qatar', '卡塔尔'],
  ['RE', 'REU', 'Réunion', '留尼汪'],
  ['RO', 'ROU', 'Romania', '罗马尼亚'],
  ['RS', 'SRB', 'Serbia', '塞尔维亚'],
  ['RU', 'RUS', 'Russia', '俄罗斯'],
  ['RW', 'RWA', 'Rwanda', '卢旺达'],
  ['SA', 'SAU', 'Saudi Arabia', '沙特阿拉伯'],
  ['SB', 'SLB', 'Solomon Islands', '所罗门群岛'],
  ['SC', 'SYC', 'Seychelles', '塞舌尔'],
  ['SD', 'SDN', 'Sudan', '苏丹'],
  ['SE', 'SWE', 'Sweden', '瑞典'],
  ['SG', 'SGP', 'Singapore', '新加坡'],
  ['SH', 'SHN', 'Saint Helena, Ascension and Tristan da Cunha', '圣赫勒拿'],
  ['SI', 'SVN', 'Slovenia', '斯洛文尼亚'],
  ['SJ', 'SJM', 'Svalbard and Jan Mayen', '斯瓦尔巴和扬马延'],
  ['SK', 'SVK', 'Slovakia', '斯洛伐克'],
  ['SL', 'SLE', 'Sierra Leone', '塞拉利昂'],
  ['SM', 'SMR', 'San Marino', '圣马力诺'],
  ['SN', 'SEN', 'Senegal', '塞内加尔'],
  ['SO', 'SOM', 'Somalia', '索马里'],
  ['SR', 'SUR', 'Suriname', '苏里南'],
  ['SS', 'SSD', 'South Sudan', '南苏丹'],
  ['ST', 'STP', 'São Tomé and Príncipe', '圣多美和普林西比'],
  ['SV', 'SLV', 'El Salvador', '萨尔瓦多'],
  ['SX', 'SXM', 'Sint Maarten', '荷属圣马丁'],
  ['SY', 'SYR', 'Syria', '叙利亚'],
  ['SZ', 'SWZ', 'Eswatini', '斯威士兰'],
  ['TC', 'TCA', 'Turks and Caicos Islands', '特克斯和凯科斯群岛'],
  ['TD', 'TCD', 'Chad', '乍得'],
  ['TF', 'ATF', 'French Southern Territories', '法属南部领地'],
  ['TG', 'TGO', 'Togo', '多哥'],
  ['TH', 'THA', 'Thailand', '泰国'],
  ['TJ', 'TJK', 'Tajikistan', '塔吉克斯坦'],
  ['TK', 'TKL', 'Tokelau', '托克劳'],
  ['TL', 'TLS', 'Timor-Leste', '东帝汶'],
  ['TM', 'TKM', 'Turkmenistan', '土库曼斯坦'],
  ['TN', 'TUN', 'Tunisia', '突尼斯'],
  ['TO', 'TON', 'Tonga', '汤加'],
  ['TR', 'TUR', 'Turkey', '土耳其'],
  ['TT', 'TTO', 'Trinidad and Tobago', '特立尼达和多巴哥'],
  ['TV', 'TUV', 'Tuvalu', '图瓦卢'],
  ['TW', 'TWN', 'Taiwan', '台湾'],
  ['TZ', 'TZA', 'Tanzania', '坦桑尼亚'],
  ['UA', 'UKR', 'Ukraine', '乌克兰'],
  ['UG', 'UGA', 'Uganda', '乌干达'],
  ['UM', 'UMI', 'United States Minor Outlying Islands', '美国本土外小岛屿'],
  ['US', 'USA', 'United States', '美国'],
  ['UY', 'URY', 'Uruguay', '乌拉圭'],
  ['UZ', 'UZB', 'Uzbekistan', '乌兹别克斯坦'],
  ['VA', 'VAT', 'Vatican City', '梵蒂冈'],
  ['VC', 'VCT', 'Saint Vincent and the Grenadines', '圣文森特和格林纳丁斯'],
  ['VE', 'VEN', 'Venezuela', '委内瑞拉'],
  ['VG', 'VGB', 'British Virgin Islands', '英属维尔京群岛'],
  ['VI', 'VIR', 'U.S. Virgin Islands', '美属维尔京群岛'],
  ['VN', 'VNM', 'Vietnam', '越南'],
  ['VU', 'VUT', 'Vanuatu', '瓦努阿图'],
  ['WF', 'WLF', 'Wallis and Futuna', '瓦利斯和富图纳'],
  ['WS', 'WSM', 'Samoa', '萨摩亚'],
  ['YE', 'YEM', 'Yemen', '也门'],
  ['YT', 'MYT', 'Mayotte', '马约特'],
  ['ZA', 'ZAF', 'South Africa', '南非'],
  ['ZM', 'ZMB', 'Zambia', '赞比亚'],
  ['ZW', 'ZWE', 'Zimbabwe', '津巴布韦'],
];

function computeFlag(cca2) {
  if (!cca2 || cca2.length !== 2) return '';
  const a = cca2.charCodeAt(0);
  const b = cca2.charCodeAt(1);
  if (a < 65 || a > 90 || b < 65 || b > 90) return '';
  return String.fromCodePoint(0x1f1e6 + a - 65, 0x1f1e6 + b - 65);
}

const BY_CCA2 = new Map();
const BY_CCA3 = new Map();
const ALL_RECORDS = [];

for (const [cca2, cca3, enName, zhName] of RAW_REGIONS) {
  const rec = {
    cca2,
    cca3,
    name: enName,
    zhName,
    flag: computeFlag(cca2),
  };
  BY_CCA2.set(cca2, rec);
  BY_CCA3.set(cca3, rec);
  ALL_RECORDS.push(rec);
}

function cloneRecord(rec) {
  return rec
    ? {
        cca2: rec.cca2,
        cca3: rec.cca3,
        name: rec.name,
        zhName: rec.zhName,
        flag: rec.flag,
      }
    : null;
}

function resolveAny(code) {
  if (typeof code !== 'string') return null;
  const upper = code.trim().toUpperCase();
  if (upper.length === 2) {
    if (upper === 'UK') return BY_CCA2.get('GB') || null;
    return BY_CCA2.get(upper) || null;
  }
  if (upper.length === 3) {
    return BY_CCA3.get(upper) || null;
  }
  return null;
}

export function cca2ToCca3(code) {
  if (typeof code !== 'string') return null;
  const upper = code.trim().toUpperCase();
  if (upper.length !== 2) return null;
  const rec = BY_CCA2.get(upper);
  return rec ? rec.cca3 : null;
}

export function cca3ToCca2(code) {
  if (typeof code !== 'string') return null;
  const upper = code.trim().toUpperCase();
  if (upper.length !== 3) return null;
  const rec = BY_CCA3.get(upper);
  return rec ? rec.cca2 : null;
}

export function flag(code) {
  const rec = resolveAny(code);
  return rec ? rec.flag : '';
}

export function name(code, lang = 'en') {
  const rec = resolveAny(code);
  if (!rec) return '';
  return String(lang || 'en').toLowerCase().startsWith('zh') ? rec.zhName : rec.name;
}

export function info(code) {
  return cloneRecord(resolveAny(code));
}

export function list() {
  return ALL_RECORDS.map(cloneRecord);
}

// --- Region detection from proxy node names ---

const EXTRA_ZH_KEYWORDS = [
  // Greater China (Simplified & Traditional + cities)
  ['香港', 'HK'],
  ['台湾', 'TW'],
  ['台灣', 'TW'],
  ['台北', 'TW'],
  ['臺北', 'TW'],
  ['新北', 'TW'],
  ['高雄', 'TW'],
  ['台中', 'TW'],
  ['臺中', 'TW'],
  ['彰化', 'TW'],
  ['澳门', 'MO'],
  ['澳門', 'MO'],
  // Japan
  ['日本', 'JP'],
  ['东京', 'JP'],
  ['東京', 'JP'],
  ['大阪', 'JP'],
  ['埼玉', 'JP'],
  ['名古屋', 'JP'],
  ['福冈', 'JP'],
  ['福岡', 'JP'],
  ['北海道', 'JP'],
  ['京都', 'JP'],
  // Singapore
  ['新加坡', 'SG'],
  ['狮城', 'SG'],
  ['獅城', 'SG'],
  // United States
  ['美国', 'US'],
  ['美國', 'US'],
  ['洛杉矶', 'US'],
  ['洛杉磯', 'US'],
  ['圣何塞', 'US'],
  ['聖何塞', 'US'],
  ['西雅图', 'US'],
  ['西雅圖', 'US'],
  ['纽约', 'US'],
  ['紐約', 'US'],
  ['旧金山', 'US'],
  ['舊金山', 'US'],
  ['硅谷', 'US'],
  ['矽谷', 'US'],
  ['芝加哥', 'US'],
  ['达拉斯', 'US'],
  ['達拉斯', 'US'],
  ['阿什本', 'US'],
  ['弗吉尼亚', 'US'],
  ['弗吉尼亞', 'US'],
  ['迈阿密', 'US'],
  ['邁阿密', 'US'],
  ['凤凰城', 'US'],
  ['鳳凰城', 'US'],
  ['波特兰', 'US'],
  ['波特蘭', 'US'],
  ['拉斯维加斯', 'US'],
  ['亚特兰大', 'US'],
  ['亞特蘭大', 'US'],
  ['丹佛', 'US'],
  ['华盛顿', 'US'],
  ['華盛頓', 'US'],
  ['俄勒冈', 'US'],
  ['波士顿', 'US'],
  ['休斯顿', 'US'],
  ['美西', 'US'],
  ['美东', 'US'],
  ['美東', 'US'],
  // United Kingdom
  ['英国', 'GB'],
  ['英國', 'GB'],
  ['伦敦', 'GB'],
  ['倫敦', 'GB'],
  ['曼彻斯特', 'GB'],
  ['曼徹斯特', 'GB'],
  // Germany
  ['德国', 'DE'],
  ['德國', 'DE'],
  ['法兰克福', 'DE'],
  ['法蘭克福', 'DE'],
  ['柏林', 'DE'],
  ['慕尼黑', 'DE'],
  ['杜塞尔多夫', 'DE'],
  // Netherlands
  ['荷兰', 'NL'],
  ['荷蘭', 'NL'],
  ['阿姆斯特丹', 'NL'],
  // France
  ['法国', 'FR'],
  ['法國', 'FR'],
  ['巴黎', 'FR'],
  ['马赛', 'FR'],
  ['馬賽', 'FR'],
  // South Korea
  ['韩国', 'KR'],
  ['韓國', 'KR'],
  ['南韩', 'KR'],
  ['首尔', 'KR'],
  ['首爾', 'KR'],
  ['春川', 'KR'],
  ['釜山', 'KR'],
  // Canada
  ['加拿大', 'CA'],
  ['温哥华', 'CA'],
  ['溫哥華', 'CA'],
  ['多伦多', 'CA'],
  ['多倫多', 'CA'],
  ['蒙特利尔', 'CA'],
  ['蒙特利爾', 'CA'],
  // Australia
  ['澳大利亚', 'AU'],
  ['澳大利亞', 'AU'],
  ['澳洲', 'AU'],
  ['悉尼', 'AU'],
  ['墨尔本', 'AU'],
  ['墨爾本', 'AU'],
  ['布里斯班', 'AU'],
  ['珀斯', 'AU'],
  // Russia
  ['俄罗斯', 'RU'],
  ['俄羅斯', 'RU'],
  ['莫斯科', 'RU'],
  ['圣彼得堡', 'RU'],
  ['聖彼得堡', 'RU'],
  ['伯力', 'RU'],
  ['海参崴', 'RU'],
  ['新西伯利亚', 'RU'],
  // India
  ['印度', 'IN'],
  ['孟买', 'IN'],
  ['孟買', 'IN'],
  ['新德里', 'IN'],
  ['班加罗尔', 'IN'],
  ['钦奈', 'IN'],
  // Turkey
  ['土耳其', 'TR'],
  ['伊斯坦布尔', 'TR'],
  ['伊斯坦布爾', 'TR'],
  // Argentina
  ['阿根廷', 'AR'],
  ['布宜诺斯艾利斯', 'AR'],
  // Southeast Asia
  ['马来西亚', 'MY'],
  ['馬來西亞', 'MY'],
  ['马来', 'MY'],
  ['馬來', 'MY'],
  ['吉隆坡', 'MY'],
  ['泰国', 'TH'],
  ['泰國', 'TH'],
  ['曼谷', 'TH'],
  ['越南', 'VN'],
  ['胡志明', 'VN'],
  ['河内', 'VN'],
  ['河內', 'VN'],
  ['菲律宾', 'PH'],
  ['菲律賓', 'PH'],
  ['马尼拉', 'PH'],
  ['馬尼拉', 'PH'],
  ['印尼', 'ID'],
  ['印度尼西亚', 'ID'],
  ['印度尼西亞', 'ID'],
  ['雅加达', 'ID'],
  ['雅加達', 'ID'],
  // Europe
  ['瑞士', 'CH'],
  ['苏黎世', 'CH'],
  ['蘇黎世', 'CH'],
  ['日内瓦', 'CH'],
  ['瑞典', 'SE'],
  ['斯德哥尔摩', 'SE'],
  ['斯德哥爾摩', 'SE'],
  ['爱尔兰', 'IE'],
  ['愛爾蘭', 'IE'],
  ['都柏林', 'IE'],
  ['波兰', 'PL'],
  ['波蘭', 'PL'],
  ['华沙', 'PL'],
  ['華沙', 'PL'],
  ['意大利', 'IT'],
  ['義大利', 'IT'],
  ['米兰', 'IT'],
  ['米蘭', 'IT'],
  ['罗马', 'IT'],
  ['西班牙', 'ES'],
  ['马德里', 'ES'],
  ['巴塞罗那', 'ES'],
  ['芬兰', 'FI'],
  ['芬蘭', 'FI'],
  ['赫尔辛基', 'FI'],
  ['挪威', 'NO'],
  ['奥斯陆', 'NO'],
  ['丹麦', 'DK'],
  ['丹麥', 'DK'],
  ['哥本哈根', 'DK'],
  ['奥地利', 'AT'],
  ['奧地利', 'AT'],
  ['维也纳', 'AT'],
  ['捷克', 'CZ'],
  ['布拉格', 'CZ'],
  ['比利时', 'BE'],
  ['比利時', 'BE'],
  ['布鲁塞尔', 'BE'],
  ['葡萄牙', 'PT'],
  ['里斯本', 'PT'],
  ['希腊', 'GR'],
  ['希臘', 'GR'],
  ['雅典', 'GR'],
  ['乌克兰', 'UA'],
  ['烏克蘭', 'UA'],
  ['基辅', 'UA'],
  ['匈牙利', 'HU'],
  ['布达佩斯', 'HU'],
  ['罗马尼亚', 'RO'],
  ['羅馬尼亞', 'RO'],
  ['保加利亚', 'BG'],
  ['保加利亞', 'BG'],
  ['冰岛', 'IS'],
  ['冰島', 'IS'],
  ['卢森堡', 'LU'],
  ['盧森堡', 'LU'],
  ['拉脱维亚', 'LV'],
  ['立陶宛', 'LT'],
  ['爱沙尼亚', 'EE'],
  ['愛沙尼亞', 'EE'],
  ['斯洛伐克', 'SK'],
  ['塞尔维亚', 'RS'],
  ['克罗地亚', 'HR'],
  ['摩尔多瓦', 'MD'],
  // Middle East & Africa & Americas & Oceania
  ['阿联酋', 'AE'],
  ['阿聯酋', 'AE'],
  ['迪拜', 'AE'],
  ['杜拜', 'AE'],
  ['以色列', 'IL'],
  ['特拉维夫', 'IL'],
  ['沙特', 'SA'],
  ['巴西', 'BR'],
  ['圣保罗', 'BR'],
  ['聖保羅', 'BR'],
  ['墨西哥', 'MX'],
  ['智利', 'CL'],
  ['哥伦比亚', 'CO'],
  ['哥倫比亞', 'CO'],
  ['南非', 'ZA'],
  ['约翰内斯堡', 'ZA'],
  ['新西兰', 'NZ'],
  ['紐西蘭', 'NZ'],
  ['奥克兰', 'NZ'],
  ['埃及', 'EG'],
  ['尼日利亚', 'NG'],
  ['巴基斯坦', 'PK'],
  ['孟加拉', 'BD'],
  ['哈萨克斯坦', 'KZ'],
  ['柬埔寨', 'KH'],
  ['缅甸', 'MM'],
  ['緬甸', 'MM'],
  ['老挝', 'LA'],
  ['朝鲜', 'KP'],
  ['朝鮮', 'KP'],
];

const EXTRA_EN_KEYWORDS = [
  ['Hong Kong', 'HK'],
  ['HongKong', 'HK'],
  ['Taiwan', 'TW'],
  ['Taipei', 'TW'],
  ['Kaohsiung', 'TW'],
  ['Macau', 'MO'],
  ['Macao', 'MO'],
  ['Japan', 'JP'],
  ['Tokyo', 'JP'],
  ['Osaka', 'JP'],
  ['Saitama', 'JP'],
  ['Nagoya', 'JP'],
  ['Fukuoka', 'JP'],
  ['Singapore', 'SG'],
  ['United States', 'US'],
  ['America', 'US'],
  ['Los Angeles', 'US'],
  ['San Jose', 'US'],
  ['Seattle', 'US'],
  ['New York', 'US'],
  ['San Francisco', 'US'],
  ['Silicon Valley', 'US'],
  ['Chicago', 'US'],
  ['Dallas', 'US'],
  ['Ashburn', 'US'],
  ['Virginia', 'US'],
  ['Miami', 'US'],
  ['Phoenix', 'US'],
  ['Portland', 'US'],
  ['Las Vegas', 'US'],
  ['Atlanta', 'US'],
  ['Denver', 'US'],
  ['Boston', 'US'],
  ['Houston', 'US'],
  ['Oregon', 'US'],
  ['United Kingdom', 'GB'],
  ['Britain', 'GB'],
  ['England', 'GB'],
  ['London', 'GB'],
  ['Manchester', 'GB'],
  ['Germany', 'DE'],
  ['Frankfurt', 'DE'],
  ['Berlin', 'DE'],
  ['Munich', 'DE'],
  ['Netherlands', 'NL'],
  ['Holland', 'NL'],
  ['Amsterdam', 'NL'],
  ['France', 'FR'],
  ['Paris', 'FR'],
  ['Marseille', 'FR'],
  ['South Korea', 'KR'],
  ['Korea', 'KR'],
  ['Seoul', 'KR'],
  ['Chuncheon', 'KR'],
  ['Busan', 'KR'],
  ['Canada', 'CA'],
  ['Vancouver', 'CA'],
  ['Toronto', 'CA'],
  ['Montreal', 'CA'],
  ['Australia', 'AU'],
  ['Sydney', 'AU'],
  ['Melbourne', 'AU'],
  ['Brisbane', 'AU'],
  ['Perth', 'AU'],
  ['Russia', 'RU'],
  ['Moscow', 'RU'],
  ['India', 'IN'],
  ['Mumbai', 'IN'],
  ['Bangalore', 'IN'],
  ['Chennai', 'IN'],
  ['Turkey', 'TR'],
  ['Türkiye', 'TR'],
  ['Istanbul', 'TR'],
  ['Argentina', 'AR'],
  ['Buenos Aires', 'AR'],
  ['Malaysia', 'MY'],
  ['Kuala Lumpur', 'MY'],
  ['Thailand', 'TH'],
  ['Bangkok', 'TH'],
  ['Vietnam', 'VN'],
  ['Ho Chi Minh', 'VN'],
  ['Hanoi', 'VN'],
  ['Philippines', 'PH'],
  ['Manila', 'PH'],
  ['Indonesia', 'ID'],
  ['Jakarta', 'ID'],
  ['Switzerland', 'CH'],
  ['Zurich', 'CH'],
  ['Geneva', 'CH'],
  ['Sweden', 'SE'],
  ['Stockholm', 'SE'],
  ['Ireland', 'IE'],
  ['Dublin', 'IE'],
  ['Poland', 'PL'],
  ['Warsaw', 'PL'],
  ['Dubai', 'AE'],
  ['Abu Dhabi', 'AE'],
  ['Israel', 'IL'],
  ['Tel Aviv', 'IL'],
  ['Brazil', 'BR'],
  ['Sao Paulo', 'BR'],
  ['São Paulo', 'BR'],
  ['Italy', 'IT'],
  ['Milan', 'IT'],
  ['Rome', 'IT'],
  ['Spain', 'ES'],
  ['Madrid', 'ES'],
  ['Barcelona', 'ES'],
  ['Finland', 'FI'],
  ['Helsinki', 'FI'],
  ['Norway', 'NO'],
  ['Oslo', 'NO'],
  ['Denmark', 'DK'],
  ['Copenhagen', 'DK'],
  ['Austria', 'AT'],
  ['Vienna', 'AT'],
  ['Czech', 'CZ'],
  ['Czechia', 'CZ'],
  ['Prague', 'CZ'],
  ['Belgium', 'BE'],
  ['Brussels', 'BE'],
  ['Portugal', 'PT'],
  ['Lisbon', 'PT'],
  ['Greece', 'GR'],
  ['Athens', 'GR'],
  ['Ukraine', 'UA'],
  ['Kyiv', 'UA'],
  ['Kiev', 'UA'],
  ['Hungary', 'HU'],
  ['Budapest', 'HU'],
  ['Romania', 'RO'],
  ['Bucharest', 'RO'],
  ['Bulgaria', 'BG'],
  ['Sofia', 'BG'],
  ['Iceland', 'IS'],
  ['Luxembourg', 'LU'],
  ['Mexico', 'MX'],
  ['Chile', 'CL'],
  ['Colombia', 'CO'],
  ['South Africa', 'ZA'],
  ['Johannesburg', 'ZA'],
  ['New Zealand', 'NZ'],
  ['Auckland', 'NZ'],
  ['Saudi Arabia', 'SA'],
  ['Egypt', 'EG'],
  ['Nigeria', 'NG'],
  ['Pakistan', 'PK'],
  ['Bangladesh', 'BD'],
  ['Kazakhstan', 'KZ'],
  ['Cambodia', 'KH'],
  ['Myanmar', 'MM'],
  ['Laos', 'LA'],
  ['North Korea', 'KP'],
];

// Build deduplicated keyword match lists sorted longest-first
const ZH_KEYWORDS = (() => {
  const seen = new Set();
  const entries = [];
  for (const [kw, cca2] of EXTRA_ZH_KEYWORDS) {
    if (!seen.has(kw)) {
      seen.add(kw);
      entries.push([kw, cca2]);
    }
  }
  for (const rec of ALL_RECORDS) {
    if (rec.zhName && rec.zhName.length >= 2 && !seen.has(rec.zhName)) {
      seen.add(rec.zhName);
      entries.push([rec.zhName, rec.cca2]);
    }
  }
  entries.sort((a, b) => b[0].length - a[0].length);
  return entries;
})();

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const EN_KEYWORD_ENTRIES = (() => {
  const seen = new Set();
  const entries = [];
  for (const [kw, cca2] of EXTRA_EN_KEYWORDS) {
    const lower = kw.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      entries.push([kw, cca2]);
    }
  }
  for (const rec of ALL_RECORDS) {
    const lower = rec.name.toLowerCase();
    if (rec.name.length >= 4 && !seen.has(lower)) {
      seen.add(lower);
      entries.push([rec.name, rec.cca2]);
    }
  }
  entries.sort((a, b) => b[0].length - a[0].length);
  return entries.map(([kw, cca2]) => [
    new RegExp(`(?<![A-Za-z])${escapeRegex(kw)}(?![A-Za-z])`, 'i'),
    cca2,
  ]);
})();

const IATA_TO_CCA2 = new Map([
  ['HKG', 'HK'],
  ['TPE', 'TW'],
  ['KHH', 'TW'],
  ['TSA', 'TW'],
  ['MFM', 'MO'],
  ['TYO', 'JP'],
  ['NRT', 'JP'],
  ['HND', 'JP'],
  ['KIX', 'JP'],
  ['OSA', 'JP'],
  ['NGO', 'JP'],
  ['FUK', 'JP'],
  ['SGP', 'SG'],
  ['SIN', 'SG'],
  ['LAX', 'US'],
  ['SJC', 'US'],
  ['SEA', 'US'],
  ['SFO', 'US'],
  ['NYC', 'US'],
  ['JFK', 'US'],
  ['EWR', 'US'],
  ['ORD', 'US'],
  ['DFW', 'US'],
  ['IAD', 'US'],
  ['MIA', 'US'],
  ['PHX', 'US'],
  ['PDX', 'US'],
  ['LAS', 'US'],
  ['ATL', 'US'],
  ['DEN', 'US'],
  ['BOS', 'US'],
  ['HOU', 'US'],
  ['LHR', 'GB'],
  ['LON', 'GB'],
  ['MAN', 'GB'],
  ['FRA', 'DE'],
  ['BER', 'DE'],
  ['MUC', 'DE'],
  ['DUS', 'DE'],
  ['AMS', 'NL'],
  ['CDG', 'FR'],
  ['PAR', 'FR'],
  ['MRS', 'FR'],
  ['ICN', 'KR'],
  ['SEL', 'KR'],
  ['PUS', 'KR'],
  ['SYD', 'AU'],
  ['MEL', 'AU'],
  ['PER', 'AU'],
  ['BNE', 'AU'],
  ['YVR', 'CA'],
  ['YYZ', 'CA'],
  ['YUL', 'CA'],
  ['MOW', 'RU'],
  ['SVO', 'RU'],
  ['DME', 'RU'],
  ['LED', 'RU'],
  ['BOM', 'IN'],
  ['DEL', 'IN'],
  ['BLR', 'IN'],
  ['MAA', 'IN'],
  ['IST', 'TR'],
  ['EZE', 'AR'],
  ['BUE', 'AR'],
  ['KUL', 'MY'],
  ['BKK', 'TH'],
  ['SGN', 'VN'],
  ['HAN', 'VN'],
  ['MNL', 'PH'],
  ['CGK', 'ID'],
  ['JKT', 'ID'],
  ['ZRH', 'CH'],
  ['GVA', 'CH'],
  ['ARN', 'SE'],
  ['STO', 'SE'],
  ['DUB', 'IE'],
  ['WAW', 'PL'],
  ['DXB', 'AE'],
  ['AUH', 'AE'],
  ['TLV', 'IL'],
  ['GRU', 'BR'],
  ['SAO', 'BR'],
  ['GIG', 'BR'],
  ['MIL', 'IT'],
  ['MXP', 'IT'],
  ['FCO', 'IT'],
  ['MAD', 'ES'],
  ['BCN', 'ES'],
  ['HEL', 'FI'],
  ['OSL', 'NO'],
  ['CPH', 'DK'],
  ['VIE', 'AT'],
  ['PRG', 'CZ'],
  ['BRU', 'BE'],
  ['LIS', 'PT'],
  ['ATH', 'GR'],
  ['KBP', 'UA'],
  ['IEV', 'UA'],
  ['MEX', 'MX'],
  ['SCL', 'CL'],
  ['JNB', 'ZA'],
  ['AKL', 'NZ'],
]);

// 2-letter codes that collide with common English words or tech/proxy acronyms.
// Only accepted as region tokens when written in uppercase AND separated by non-letters
// (and certain pure-tech acronyms like WS/SS/TV/AI/IO/CO/ID are skipped unless unambiguous).
const STRICT_UPPER_ONLY_CODES = new Set([
  'AM',
  'AS',
  'AT',
  'BE',
  'BY',
  'DO',
  'GO',
  'IN',
  'IS',
  'IT',
  'LA',
  'MA',
  'MD',
  'ME',
  'MO',
  'MY',
  'NA',
  'NE',
  'NO',
  'OM',
  'PA',
  'PE',
  'RE',
  'SA',
  'SI',
  'SO',
  'ST',
  'TO',
]);

// Tokens that appear constantly in proxy names and are almost never country codes
const PROXY_TOKEN_BLACKLIST = new Set([
  'AI',
  'IO',
  'TV',
  'WS',
  'SS',
  'CO',
  'ID',
  'CC',
  'GG',
  'VIP',
  'PRO',
  'COM',
  'NET',
  'ORG',
  'CDN',
  'DNS',
  'VPN',
  'TCP',
  'UDP',
  'TLS',
  'SSL',
  'SSH',
  'FTP',
  'NAT',
  'ISP',
  'IDC',
  'BGP',
  'GIA',
  'GPT',
  'MAX',
  'MIN',
  'NEW',
  'OLD',
  'TOP',
  'LOW',
  'ALL',
  'ANY',
  'ONE',
  'TWO',
  'END',
  'RUN',
  'SET',
  'GET',
  'APP',
  'WEB',
  'API',
  'DEV',
  'AND',
  'FOR',
  'THE',
  'NOT',
  'ARE',
  'CAN',
  'USE',
  'TRY',
  'MAC',
  'ARM',
  'EST',
  'PST',
  'CST',
  'UTC',
  'GMT',
]);

const FLAG_PAIR_RE = /[\u{1F1E6}-\u{1F1FF}]{2}/gu;
const ALPHA_TOKEN_RE = /(?<![A-Za-z])([A-Za-z]{2,3})(?![A-Za-z])/g;

/**
 * Detect region metadata from a proxy node name or descriptive text.
 *
 * Detection priority:
 * 1. Flag emoji (Regional Indicator pair)
 * 2. Chinese & English country/city names
 * 3. IATA airport/city codes
 * 4. Word-bounded CCA3 / CCA2 codes (with false-positive filtering)
 */
export function detect(text) {
  if (typeof text !== 'string' || !text.trim()) return null;

  // 1. Flag emoji detection
  FLAG_PAIR_RE.lastIndex = 0;
  let flagMatch;
  while ((flagMatch = FLAG_PAIR_RE.exec(text)) !== null) {
    const cps = [...flagMatch[0]].map((ch) => ch.codePointAt(0));
    if (cps.length === 2) {
      const code = String.fromCharCode(cps[0] - 0x1f1e6 + 65, cps[1] - 0x1f1e6 + 65);
      const rec = BY_CCA2.get(code);
      if (rec) return cloneRecord(rec);
    }
  }

  // 2a. Chinese country/region & major city names
  for (const [kw, cca2] of ZH_KEYWORDS) {
    if (text.includes(kw)) {
      const rec = BY_CCA2.get(cca2);
      if (rec) return cloneRecord(rec);
    }
  }

  // 2b. English country/region & major city names (word-bounded)
  for (const [re, cca2] of EN_KEYWORD_ENTRIES) {
    if (re.test(text)) {
      const rec = BY_CCA2.get(cca2);
      if (rec) return cloneRecord(rec);
    }
  }

  // Extract ASCII 2-3 letter tokens bounded by non-letters
  const tokens = [];
  ALPHA_TOKEN_RE.lastIndex = 0;
  let tokMatch;
  while ((tokMatch = ALPHA_TOKEN_RE.exec(text)) !== null) {
    tokens.push({
      raw: tokMatch[1],
      upper: tokMatch[1].toUpperCase(),
      index: tokMatch.index,
      nextChar: text[tokMatch.index + tokMatch[1].length] || '',
    });
  }

  // 3. IATA airport/city codes
  for (const tok of tokens) {
    if (tok.upper.length !== 3) continue;
    if (PROXY_TOKEN_BLACKLIST.has(tok.upper)) continue;
    const cca2 = IATA_TO_CCA2.get(tok.upper);
    if (cca2) {
      const rec = BY_CCA2.get(cca2);
      if (rec) return cloneRecord(rec);
    }
  }

  // 4a. CCA3 codes
  for (const tok of tokens) {
    if (tok.upper.length !== 3) continue;
    if (PROXY_TOKEN_BLACKLIST.has(tok.upper)) continue;
    const rec = BY_CCA3.get(tok.upper);
    if (rec) return cloneRecord(rec);
  }

  // 4b. CCA2 codes (plus common UK -> GB alias)
  for (const tok of tokens) {
    if (tok.upper.length !== 2) continue;
    if (PROXY_TOKEN_BLACKLIST.has(tok.upper)) continue;
    // Skip "CN2" (China Telecom CN2 GIA route tag commonly attached to overseas servers)
    if (tok.upper === 'CN' && tok.nextChar === '2') continue;
    if (STRICT_UPPER_ONLY_CODES.has(tok.upper) && tok.raw !== tok.upper) continue;

    const lookupCode = tok.upper === 'UK' ? 'GB' : tok.upper;
    const rec = BY_CCA2.get(lookupCode);
    if (rec) return cloneRecord(rec);
  }

  return null;
}
