// Home kits (2025/26 colours) keyed by Transfermarkt club_id.
// Drawn as simple SVG shirts by src/components/Kit.tsx.

export type KitPattern = 'plain' | 'stripes' | 'hoops' | 'halves';

export interface KitDef {
  primary: string;    // main body colour
  secondary: string;  // stripes / hoops / second half colour
  pattern: KitPattern;
  sleeves?: string;   // sleeve colour if different from the body
  trim: string;       // collar and cuffs
  abbr: string;       // 3-letter scoreboard code
}

export const KITS: Record<number, KitDef> = {
  // ---- Premier League 2025/26
  11: { primary: '#EF0107', secondary: '#EF0107', pattern: 'plain', sleeves: '#FFFFFF', trim: '#FFFFFF', abbr: 'ARS' },     // Arsenal
  405: { primary: '#670E36', secondary: '#670E36', pattern: 'plain', sleeves: '#95BFE5', trim: '#95BFE5', abbr: 'AVL' },    // Aston Villa
  989: { primary: '#DA291C', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'BOU' },                       // Bournemouth
  1148: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'BRE' },                      // Brentford
  1237: { primary: '#0057B8', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0057B8', abbr: 'BHA' },                      // Brighton
  1132: { primary: '#6C1D45', secondary: '#6C1D45', pattern: 'plain', sleeves: '#99D6EA', trim: '#99D6EA', abbr: 'BUR' },    // Burnley
  631: { primary: '#034694', secondary: '#034694', pattern: 'plain', trim: '#FFFFFF', abbr: 'CHE' },                         // Chelsea
  873: { primary: '#1B458F', secondary: '#C4122E', pattern: 'stripes', trim: '#C4122E', abbr: 'CRY' },                       // Crystal Palace
  29: { primary: '#003399', secondary: '#003399', pattern: 'plain', trim: '#FFFFFF', abbr: 'EVE' },                          // Everton
  931: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#000000', abbr: 'FUL' },                         // Fulham
  399: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#1D428A', abbr: 'LEE' },                         // Leeds United
  31: { primary: '#C8102E', secondary: '#C8102E', pattern: 'plain', trim: '#FFFFFF', abbr: 'LIV' },                          // Liverpool
  281: { primary: '#6CABDD', secondary: '#6CABDD', pattern: 'plain', trim: '#1C2C5B', abbr: 'MCI' },                         // Manchester City
  985: { primary: '#DA291C', secondary: '#DA291C', pattern: 'plain', trim: '#000000', abbr: 'MUN' },                         // Manchester United
  762: { primary: '#241F20', secondary: '#FFFFFF', pattern: 'stripes', trim: '#241F20', abbr: 'NEW' },                      // Newcastle United
  703: { primary: '#DD0000', secondary: '#DD0000', pattern: 'plain', trim: '#FFFFFF', abbr: 'NFO' },                         // Nottingham Forest
  289: { primary: '#EB172B', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'SUN' },                       // Sunderland
  148: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#132257', abbr: 'TOT' },                         // Tottenham Hotspur
  379: { primary: '#7A263A', secondary: '#7A263A', pattern: 'plain', sleeves: '#1BB1E7', trim: '#1BB1E7', abbr: 'WHU' },    // West Ham United
  543: { primary: '#FDB913', secondary: '#FDB913', pattern: 'plain', trim: '#231F20', abbr: 'WOL' },                         // Wolves

  // ---- promotion pool
  1003: { primary: '#003090', secondary: '#003090', pattern: 'plain', trim: '#FDBE11', abbr: 'LEI' },                       // Leicester City
  180: { primary: '#D71920', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'SOU' },                       // Southampton
  677: { primary: '#0044A9', secondary: '#0044A9', pattern: 'plain', trim: '#FFFFFF', abbr: 'IPS' },                         // Ipswich Town
  350: { primary: '#EE2737', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'SHU' },                       // Sheffield United
  1031: { primary: '#F78F1E', secondary: '#F78F1E', pattern: 'plain', trim: '#002D62', abbr: 'LUT' },                        // Luton Town
  1123: { primary: '#FFF200', secondary: '#FFF200', pattern: 'plain', trim: '#00A650', abbr: 'NOR' },                        // Norwich City
  1010: { primary: '#FBEE23', secondary: '#FBEE23', pattern: 'plain', trim: '#000000', abbr: 'WAT' },                        // Watford
  984: { primary: '#122F67', secondary: '#FFFFFF', pattern: 'stripes', trim: '#122F67', abbr: 'WBA' },                       // West Bromwich Albion

  // ---- LaLiga
  418: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#FEBE10', abbr: 'RMA' }, // Real Madrid
  131: { primary: '#A50044', secondary: '#004D98', pattern: 'stripes', trim: '#EDBB00', abbr: 'BAR' }, // Barcelona
  13: { primary: '#CB3524', secondary: '#FFFFFF', pattern: 'stripes', trim: '#272E61', abbr: 'ATM' }, // Atlético de Madrid
  1050: { primary: '#FFE667', secondary: '#FFE667', pattern: 'plain', trim: '#005187', abbr: 'VIL' }, // Villarreal
  681: { primary: '#0067B1', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0067B1', abbr: 'RSO' }, // Real Sociedad
  621: { primary: '#EE2523', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'ATH' }, // Athletic Bilbao
  940: { primary: '#8AC3EE', secondary: '#8AC3EE', pattern: 'plain', trim: '#E5254E', abbr: 'CEL' }, // Celta de Vigo
  150: { primary: '#00954C', secondary: '#FFFFFF', pattern: 'stripes', trim: '#00954C', abbr: 'BET' }, // Real Betis
  12321: { primary: '#CD2534', secondary: '#FFFFFF', pattern: 'stripes', trim: '#CD2534', abbr: 'GIR' }, // Girona
  368: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#D81920', abbr: 'SEV' }, // Sevilla
  1531: { primary: '#FFFFFF', secondary: '#05642C', pattern: 'halves', trim: '#05642C', abbr: 'ELC' }, // Elche
  3368: { primary: '#004F98', secondary: '#B4053F', pattern: 'stripes', trim: '#B4053F', abbr: 'LEV' }, // Levante
  1049: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#000000', abbr: 'VAL' }, // Valencia
  331: { primary: '#D91A21', secondary: '#D91A21', pattern: 'plain', trim: '#0A346F', abbr: 'OSA' }, // Osasuna
  714: { primary: '#007FC8', secondary: '#FFFFFF', pattern: 'stripes', trim: '#007FC8', abbr: 'ESP' }, // Espanyol
  367: { primary: '#FFFFFF', secondary: '#E53027', pattern: 'plain', trim: '#E53027', abbr: 'RAY' }, // Rayo Vallecano
  3709: { primary: '#005999', secondary: '#005999', pattern: 'plain', trim: '#FFFFFF', abbr: 'GET' }, // Getafe
  1108: { primary: '#0761AF', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0761AF', abbr: 'ALA' }, // Alavés
  237: { primary: '#E20613', secondary: '#E20613', pattern: 'plain', trim: '#000000', abbr: 'MLL' }, // Mallorca
  2497: { primary: '#0055A4', secondary: '#0055A4', pattern: 'plain', trim: '#FFFFFF', abbr: 'OVI' }, // Real Oviedo

  // ---- LaLiga 2 pool
  1244: { primary: '#0055A4', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0055A4', abbr: 'LEG' }, // Leganés
  2687: { primary: '#FFE500', secondary: '#FFE500', pattern: 'plain', trim: '#0045A5', abbr: 'CAD' }, // Cádiz
  472: { primary: '#FFE400', secondary: '#FFE400', pattern: 'plain', trim: '#0058A5', abbr: 'LPA' }, // Las Palmas
  3302: { primary: '#EE1119', secondary: '#FFFFFF', pattern: 'stripes', trim: '#EE1119', abbr: 'ALM' }, // Almería
  366: { primary: '#5B2B82', secondary: '#FFFFFF', pattern: 'stripes', trim: '#5B2B82', abbr: 'VLL' }, // Real Valladolid
  16795: { primary: '#C8102E', secondary: '#FFFFFF', pattern: 'hoops', trim: '#C8102E', abbr: 'GRA' }, // Granada

  // ---- Serie A
  506: { primary: '#FFFFFF', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'JUV' }, // Juventus
  46: { primary: '#0068A8', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'INT' }, // Inter Milan
  12: { primary: '#8E1F2F', secondary: '#8E1F2F', pattern: 'plain', trim: '#F0BC42', abbr: 'ROM' }, // Roma
  6195: { primary: '#12A0D7', secondary: '#12A0D7', pattern: 'plain', trim: '#FFFFFF', abbr: 'NAP' }, // Napoli
  5: { primary: '#FB090B', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'MIL' }, // AC Milan
  800: { primary: '#1E71B8', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'ATA' }, // Atalanta
  6574: { primary: '#00A752', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'SAS' }, // Sassuolo
  1047: { primary: '#0E2E5C', secondary: '#0E2E5C', pattern: 'plain', trim: '#FFFFFF', abbr: 'COM' }, // Como
  1025: { primary: '#1A2F48', secondary: '#A21C26', pattern: 'stripes', trim: '#A21C26', abbr: 'BOL' }, // Bologna
  398: { primary: '#87D8F7', secondary: '#87D8F7', pattern: 'plain', trim: '#FFFFFF', abbr: 'LAZ' }, // Lazio
  430: { primary: '#482E92', secondary: '#482E92', pattern: 'plain', trim: '#FFFFFF', abbr: 'FIO' }, // Fiorentina
  410: { primary: '#FFFFFF', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'UDI' }, // Udinese
  130: { primary: '#FFFFFF', secondary: '#FFDA00', pattern: 'plain', trim: '#1B4094', abbr: 'PAR' }, // Parma
  252: { primary: '#A4182D', secondary: '#002855', pattern: 'halves', trim: '#002855', abbr: 'GEN' }, // Genoa
  2239: { primary: '#C8102E', secondary: '#9A9A9A', pattern: 'stripes', trim: '#9A9A9A', abbr: 'CRE' }, // Cremonese
  416: { primary: '#8A1E03', secondary: '#8A1E03', pattern: 'plain', trim: '#FFFFFF', abbr: 'TOR' }, // Torino
  1390: { primary: '#A01C2B', secondary: '#002350', pattern: 'halves', trim: '#002350', abbr: 'CAG' }, // Cagliari
  1005: { primary: '#FFDD00', secondary: '#E2001A', pattern: 'stripes', trim: '#E2001A', abbr: 'LEC' }, // Lecce
  4172: { primary: '#000000', secondary: '#0067B1', pattern: 'stripes', trim: '#0067B1', abbr: 'PIS' }, // Pisa
  276: { primary: '#002F6C', secondary: '#FFD100', pattern: 'plain', trim: '#FFD100', abbr: 'VER' }, // Hellas Verona

  // ---- Serie B pool
  607: { primary: '#000000', secondary: '#F47D20', pattern: 'plain', trim: '#00845A', abbr: 'VEN' }, // Venezia
  1038: { primary: '#1B5497', secondary: '#1B5497', pattern: 'plain', sleeves: '#1B5497', trim: '#FFFFFF', abbr: 'SAM' }, // Sampdoria
  380: { primary: '#7C1F3D', secondary: '#7C1F3D', pattern: 'plain', trim: '#FFFFFF', abbr: 'SAL' }, // Salernitana
  8970: { primary: '#FFE600', secondary: '#0055A4', pattern: 'plain', trim: '#0055A4', abbr: 'FRO' }, // Frosinone
  2919: { primary: '#E20613', secondary: '#FFFFFF', pattern: 'halves', trim: '#FFFFFF', abbr: 'MON' }, // Monza
  749: { primary: '#005BAC', secondary: '#005BAC', pattern: 'plain', trim: '#FFFFFF', abbr: 'EMP' }, // Empoli

  // ---- Bundesliga
  27: { primary: '#DC052D', secondary: '#DC052D', pattern: 'plain', trim: '#FFFFFF', abbr: 'FCB' }, // Bayern Munich
  16: { primary: '#FDE100', secondary: '#FDE100', pattern: 'plain', trim: '#000000', abbr: 'BVB' }, // Borussia Dortmund
  79: { primary: '#FFFFFF', secondary: '#E32219', pattern: 'hoops', trim: '#E32219', abbr: 'VFB' }, // VfB Stuttgart
  15: { primary: '#E32221', secondary: '#000000', pattern: 'halves', trim: '#000000', abbr: 'B04' }, // Bayer Leverkusen
  24: { primary: '#000000', secondary: '#E1000F', pattern: 'plain', trim: '#E1000F', abbr: 'SGE' }, // Eintracht Frankfurt
  23826: { primary: '#FFFFFF', secondary: '#DD0741', pattern: 'plain', trim: '#DD0741', abbr: 'RBL' }, // RB Leipzig
  60: { primary: '#E2001A', secondary: '#E2001A', pattern: 'plain', trim: '#000000', abbr: 'SCF' }, // SC Freiburg
  533: { primary: '#1961B5', secondary: '#1961B5', pattern: 'plain', trim: '#FFFFFF', abbr: 'TSG' }, // Hoffenheim
  41: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#0A3F86', abbr: 'HSV' }, // Hamburger SV
  89: { primary: '#EB1923', secondary: '#EB1923', pattern: 'plain', trim: '#FFFFFF', abbr: 'FCU' }, // Union Berlin
  3: { primary: '#FFFFFF', secondary: '#ED1C24', pattern: 'plain', trim: '#ED1C24', abbr: 'KOE' }, // 1. FC Köln
  86: { primary: '#1D9053', secondary: '#1D9053', pattern: 'plain', trim: '#FFFFFF', abbr: 'SVW' }, // Werder Bremen
  18: { primary: '#FFFFFF', secondary: '#000000', pattern: 'plain', trim: '#00A651', abbr: 'BMG' }, // Mönchengladbach
  82: { primary: '#65B32E', secondary: '#65B32E', pattern: 'plain', trim: '#FFFFFF', abbr: 'WOB' }, // VfL Wolfsburg
  39: { primary: '#ED1C24', secondary: '#ED1C24', pattern: 'plain', trim: '#FFFFFF', abbr: 'M05' }, // Mainz 05
  167: { primary: '#FFFFFF', secondary: '#BA3733', pattern: 'plain', trim: '#46714D', abbr: 'FCA' }, // Augsburg
  35: { primary: '#624839', secondary: '#624839', pattern: 'plain', trim: '#FFFFFF', abbr: 'STP' }, // St. Pauli
  2036: { primary: '#E30613', secondary: '#005DA9', pattern: 'plain', trim: '#005DA9', abbr: 'HDH' }, // Heidenheim

  // ---- 2. Bundesliga pool
  80: { primary: '#005CA9', secondary: '#005CA9', pattern: 'plain', trim: '#FFFFFF', abbr: 'BOC' }, // VfL Bochum
  33: { primary: '#004D9D', secondary: '#004D9D', pattern: 'plain', trim: '#FFFFFF', abbr: 'S04' }, // Schalke 04
  65: { primary: '#FFFFFF', secondary: '#00995D', pattern: 'plain', trim: '#00995D', abbr: 'SGF' }, // Greuther Fürth
  269: { primary: '#0A3E8A', secondary: '#0A3E8A', pattern: 'plain', trim: '#E4002B', abbr: 'KSV' }, // Holstein Kiel
  44: { primary: '#005CA9', secondary: '#FFFFFF', pattern: 'stripes', trim: '#005CA9', abbr: 'BSC' }, // Hertha BSC
  105: { primary: '#004E9F', secondary: '#004E9F', pattern: 'plain', trim: '#FFFFFF', abbr: 'D98' }, // Darmstadt 98

  // ---- Ligue 1
  583: { primary: '#004170', secondary: '#004170', pattern: 'plain', trim: '#DA291C', abbr: 'PSG' }, // Paris Saint-Germain
  244: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#2FAEE0', abbr: 'OM' }, // Marseille
  162: { primary: '#E51B22', secondary: '#FFFFFF', pattern: 'halves', trim: '#FFFFFF', abbr: 'ASM' }, // AS Monaco
  667: { primary: '#009FE3', secondary: '#009FE3', pattern: 'plain', trim: '#FFFFFF', abbr: 'RCS' }, // Strasbourg
  273: { primary: '#E13327', secondary: '#E13327', pattern: 'plain', sleeves: '#000000', trim: '#000000', abbr: 'REN' }, // Stade Rennais
  1082: { primary: '#E01E13', secondary: '#E01E13', pattern: 'plain', trim: '#20325F', abbr: 'LOS' }, // Lille
  1041: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#DA0812', abbr: 'OL' }, // Lyon
  417: { primary: '#C8102E', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'NIC' }, // Nice
  10004: { primary: '#1E2A5C', secondary: '#1E2A5C', pattern: 'plain', trim: '#C9A653', abbr: 'PFC' }, // Paris FC
  826: { primary: '#FFE600', secondary: '#EC1C24', pattern: 'plain', trim: '#EC1C24', abbr: 'RCL' }, // RC Lens
  1158: { primary: '#F58113', secondary: '#F58113', pattern: 'plain', trim: '#000000', abbr: 'FCL' }, // Lorient
  415: { primary: '#5E2D89', secondary: '#5E2D89', pattern: 'plain', trim: '#FFFFFF', abbr: 'TFC' }, // Toulouse
  3911: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', trim: '#FFFFFF', abbr: 'SB2' }, // Brest
  290: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#004A99', abbr: 'AJA' }, // Auxerre
  1420: { primary: '#000000', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'SCO' }, // Angers
  738: { primary: '#87CEEB', secondary: '#1E3768', pattern: 'halves', trim: '#1E3768', abbr: 'HAC' }, // Le Havre
  995: { primary: '#FCE500', secondary: '#FCE500', pattern: 'plain', trim: '#00843D', abbr: 'NAN' }, // Nantes
  347: { primary: '#8A1538', secondary: '#8A1538', pattern: 'plain', trim: '#FFFFFF', abbr: 'MET' }, // Metz

  // ---- Ligue 2 pool
  3524: { primary: '#B5121B', secondary: '#13294B', pattern: 'halves', trim: '#13294B', abbr: 'CF6' }, // Clermont
  1095: { primary: '#00A3E0', secondary: '#00A3E0', pattern: 'plain', trim: '#FFFFFF', abbr: 'TRO' }, // Troyes
  1421: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', sleeves: '#FFFFFF', trim: '#FFFFFF', abbr: 'SDR' }, // Stade Reims
  969: { primary: '#002F6C', secondary: '#F58113', pattern: 'plain', trim: '#F58113', abbr: 'MHS' }, // Montpellier
  618: { primary: '#00873D', secondary: '#00873D', pattern: 'plain', trim: '#FFFFFF', abbr: 'ASS' }, // Saint-Étienne
  1147: { primary: '#FFFFFF', secondary: '#E30613', pattern: 'plain', trim: '#E30613', abbr: 'ACA' }, // Ajaccio

  // ---- Eredivisie
  383: { primary: '#ED1C24', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'PSV' }, // PSV Eindhoven
  234: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'halves', trim: '#000000', abbr: 'FEY' }, // Feyenoord
  1090: { primary: '#E2001A', secondary: '#E2001A', pattern: 'plain', trim: '#FFFFFF', abbr: 'AZ' }, // AZ Alkmaar
  610: { primary: '#FFFFFF', secondary: '#D2122E', pattern: 'plain', trim: '#D2122E', abbr: 'AJA' }, // Ajax
  317: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', trim: '#FFFFFF', abbr: 'TWE' }, // Twente
  200: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', trim: '#FFFFFF', abbr: 'UTR' }, // Utrecht
  306: { primary: '#0050A0', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0050A0', abbr: 'HEE' }, // Heerenveen
  467: { primary: '#E30613', secondary: '#00843D', pattern: 'stripes', trim: '#000000', abbr: 'NEC' }, // NEC
  202: { primary: '#00843D', secondary: '#FFFFFF', pattern: 'halves', trim: '#00843D', abbr: 'GRO' }, // Groningen
  1435: { primary: '#C8102E', secondary: '#FFD600', pattern: 'halves', trim: '#FFD600', abbr: 'GAE' }, // Go Ahead Eagles
  468: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'SPA' }, // Sparta Rotterdam
  385: { primary: '#FFD600', secondary: '#00843D', pattern: 'plain', trim: '#00843D', abbr: 'FOR' }, // Fortuna Sittard
  1434: { primary: '#FFFFFF', secondary: '#E30613', pattern: 'plain', trim: '#E30613', abbr: 'TEL' }, // Telstar
  1269: { primary: '#0062B0', secondary: '#FFFFFF', pattern: 'plain', trim: '#FFFFFF', abbr: 'PEC' }, // PEC Zwolle
  132: { primary: '#FFD600', secondary: '#000000', pattern: 'plain', trim: '#000000', abbr: 'NAC' }, // NAC Breda
  798: { primary: '#E30613', secondary: '#000000', pattern: 'halves', trim: '#000000', abbr: 'EXC' }, // Excelsior
  1304: { primary: '#000000', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'HER' }, // Heracles
  724: { primary: '#F58113', secondary: '#F58113', pattern: 'plain', trim: '#000000', abbr: 'VOL' }, // Volendam

  // ---- Eerste Divisie pool
  499: { primary: '#FFD600', secondary: '#000000', pattern: 'stripes', trim: '#000000', abbr: 'VIT' }, // Vitesse
  403: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0050A0', abbr: 'WIL' }, // Willem II
  1283: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'stripes', trim: '#FFFFFF', abbr: 'EMM' }, // Emmen
  723: { primary: '#E30613', secondary: '#000000', pattern: 'plain', trim: '#000000', abbr: 'ALC' }, // Almere City
  235: { primary: '#FFD600', secondary: '#0050A0', pattern: 'plain', trim: '#0050A0', abbr: 'RKC' }, // RKC Waalwijk
  133: { primary: '#FFD600', secondary: '#0050A0', pattern: 'plain', trim: '#0050A0', abbr: 'CAM' }, // Cambuur

  // ---- Liga Portugal
  336: { primary: '#008057', secondary: '#FFFFFF', pattern: 'hoops', trim: '#008057', abbr: 'SCP' }, // Sporting CP
  720: { primary: '#0047BA', secondary: '#FFFFFF', pattern: 'stripes', trim: '#0047BA', abbr: 'FCP' }, // Porto
  294: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', trim: '#FFFFFF', abbr: 'SLB' }, // Benfica
  1075: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', sleeves: '#FFFFFF', trim: '#FFFFFF', abbr: 'SCB' }, // SC Braga
  3329: { primary: '#0050A0', secondary: '#FFFFFF', pattern: 'halves', trim: '#0050A0', abbr: 'FAM' }, // Famalicão
  1465: { primary: '#FFD600', secondary: '#0050A0', pattern: 'stripes', trim: '#0050A0', abbr: 'EST' }, // Estoril
  2420: { primary: '#FFFFFF', secondary: '#FFFFFF', pattern: 'plain', trim: '#000000', abbr: 'VSC' }, // Vitória Guimarães
  2521: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'stripes', trim: '#E30613', abbr: 'ALV' }, // Alverca
  2423: { primary: '#E30613', secondary: '#E30613', pattern: 'plain', trim: '#FFFFFF', abbr: 'SCL' }, // Santa Clara
  2424: { primary: '#E30613', secondary: '#0050A0', pattern: 'halves', trim: '#0050A0', abbr: 'GIL' }, // Gil Vicente
  2425: { primary: '#00843D', secondary: '#FFFFFF', pattern: 'stripes', trim: '#00843D', abbr: 'RIO' }, // Rio Ave
  7179: { primary: '#FFD600', secondary: '#00843D', pattern: 'stripes', trim: '#00843D', abbr: 'TON' }, // Tondela
  3268: { primary: '#000000', secondary: '#000000', pattern: 'plain', trim: '#FFFFFF', abbr: 'CPI' }, // Casa Pia
  8024: { primary: '#FFD600', secondary: '#0050A0', pattern: 'plain', trim: '#0050A0', abbr: 'ARO' }, // Arouca
  979: { primary: '#00843D', secondary: '#FFFFFF', pattern: 'halves', trim: '#00843D', abbr: 'MOR' }, // Moreirense
  2431: { primary: '#E30613', secondary: '#00843D', pattern: 'stripes', trim: '#FFFFFF', abbr: 'EAM' }, // Estrela Amadora
  982: { primary: '#000000', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'NAC' }, // Nacional
  110302: { primary: '#E30613', secondary: '#FFFFFF', pattern: 'halves', trim: '#FFFFFF', abbr: 'AVS' }, // AVS

  // ---- Liga Portugal 2 pool
  2503: { primary: '#000000', secondary: '#FFFFFF', pattern: 'plain', trim: '#FFFFFF', abbr: 'BOA' }, // Boavista
  6912: { primary: '#0050A0', secondary: '#FFFFFF', pattern: 'plain', trim: '#FFFFFF', abbr: 'VIZ' }, // Vizela
  1301: { primary: '#E30613', secondary: '#00843D', pattern: 'stripes', trim: '#00843D', abbr: 'MAR' }, // Marítimo
  7378: { primary: '#000000', secondary: '#FFFFFF', pattern: 'stripes', trim: '#000000', abbr: 'POR' }, // Portimonense
  3325: { primary: '#0050A0', secondary: '#E30613', pattern: 'stripes', trim: '#E30613', abbr: 'CHA' }, // Chaves
  4294: { primary: '#FFFFFF', secondary: '#000000', pattern: 'plain', trim: '#000000', abbr: 'FAR' }, // Farense
};

/** Every club in the seven leagues and their pools has a kit above. Anything else (the generated
 *  lower-league cup clubs) gets a deterministic colour from its id. */
export function kitFor(clubId: number, shortName = ''): KitDef {
  const k = KITS[clubId];
  if (k) return k;
  let h = clubId * 2654435761;
  h = (h ^ (h >>> 16)) >>> 0;
  const hue = h % 360;
  const primary = `hsl(${hue} 65% 42%)`;
  const secondary = `hsl(${(hue + 180) % 360} 15% 92%)`;
  const pattern: KitPattern = (['plain', 'plain', 'stripes', 'hoops'] as KitPattern[])[h % 4];
  return {
    primary, secondary, pattern, trim: secondary,
    abbr: (shortName.replace(/[^A-Za-z]/g, '').slice(0, 3) || 'CLB').toUpperCase(),
  };
}
