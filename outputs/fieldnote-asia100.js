// Asia wrestling 채널(#yt-asia) 소스 탭: 영어권 시청자용 레슬링·그래플링 영상 후보 (처음 100개 + 영어 다큐·해설 추가).
// 2026-12-22 YouTube 검색(인기순·US) + 'wrestling' 검색 + '조던 버로우' 검색 + 내 구독 피드에서 실제 링크만 골랐어요.
// src: o = 공식 채널 · f = 공식이지만 저작권 신고 잦음(Flo) · c = 분석·강좌 채널 · r = 모음·재업로드(다운로드 주의) · s = 내 구독 채널
// views = 수집 당시 조회수 (0 = 확인 안 됨)
const ASIA100_CATS = [
  ['doc', '🎥 영어 다큐·체험', '영어로 말하는 다큐·여행·체험 영상. 스모·몽골·다게스탄·씨름을 영어권에 소개하는 각도.'],
  ['talk', '🎙 영어 해설·분석', '영어 기술 분석·규칙 설명·토크. 영어 자막·대본 참고용으로도 좋아요.'],
  ['jp', '🇯🇵 일본 레슬링', '스사키 유이·키요오카 등. 영어권 팬이 "일본은 왜 강한가"를 궁금해해요.'],
  ['judo', '🥋 일본 유도', '오노 쇼헤이 등. 그래플링 팬이 좋아하는 던지기 장면.'],
  ['ir', '🇮🇷 이란', '야즈다니·골레이즈. 미국 팬과 라이벌 서사가 강해요.'],
  ['ca', '🌏 인도·중앙아시아', '인도·카자흐·키르기스·우즈벡. 올림픽 명장면과 이변.'],
  ['mk', '🇲🇳🇰🇷 몽골 부흐·한국 씨름', '전통 레슬링. 영어권에선 낯설어서 신기해해요.'],
  ['dag', '🏔 다게스탄·하빕', 'MMA 팬 유입이 가장 큰 주제.'],
  ['jb', '🇺🇸 조던 버로우', '더블레그의 교과서. 아시아 선수와 붙은 경기도 있어요.'],
  ['oly', '🏅 올림픽·세계선수권', '공식 하이라이트. 누구나 아는 큰 무대.'],
  ['greco', '🤸 그레코로만·던지기', '카렐린, 수플렉스. 화면이 큰 기술.'],
  ['ncaa', '🎓 미국 대학 레슬링(NCAA)', '영어권 레슬링 팬의 중심.'],
  ['bjj', '🥋 주짓수·ADCC', '그래플링 팬. 레슬링과 비교하는 각도.'],
  ['mma', '🎯 MMA 레슬링 분석', '하빕·이슬람 테이크다운 분석.'],
  ['sumo', '🍙 스모', '몽골 요코즈나(하쿠호·아사쇼류) 서사.'],
  ['tech', '📚 기술 강좌', '입문자가 저장하는 영상.'],
  ['sub', '📺 내 구독 채널', 'Purler Wrestling · Cary Kolat (구독 피드).'],
];
const ASIA100 = [
  ['jp', '8RZYSl8ptyA', 'S. SEEMA (IND) v. Y. SUSAKI (JPN) | WW 50 kg | Round 4', 'United World Wrestling', 560150, '4:49', 'o'],
  ['jp', 'D1pHNvbLyVg', 'SUSAKI Yui (JPN) vs. Ziqi FENG (CHN) | 2024 Seniors Asian Championships', 'United World Wrestling', 267777, '8:11', 'o'],
  ['jp', 'xPXVbDkXguY', 'GOLD WW - 50 kg: Y. SUSAKI (JPN) v. W. CONDER (USA)', 'United World Wrestling', 224674, '4:57', 'o'],
  ['jp', '-WqVcYAl6JU', 'Top Five Career Moments: Yui SUSAKI (JPN)', 'United World Wrestling', 175953, '3:11', 'o'],
  ['jp', 'Bhrri5-HqT8', 'Back on her THRONE! SUSAKI pins NEELAM to reclaim world gold! | 2026 Worlds', 'United World Wrestling', 129815, '3:27', 'o'],
  ['jp', 'KDBzYdPttK0', 'The SECRET Behind Japan’s Wrestling Dominance', 'wrestletok21', 115227, '12:51', 'c'],
  ['jp', 'Rl0_m0qnz50', 'Rahman AMOUZADKHALILI (IRI) vs. Kotaro KIYOOKA (JPN) | World Championships', 'United World Wrestling', 319218, '5:07', 'o'],
  ['jp', 'j1zaSDrutSc', 'Was this a takedown? Arash YOSHIDA (JPN) vs. Hassan YAZDANICHARATI', 'United World Wrestling', 283739, '10:04', 'o'],
  ['judo', '_TzIO1mzbsE', 'Top 20 Ippons of Ono Shohei 大野将平', 'International Judo Federation', 2441011, '5:31', 'o'],
  ['judo', 'rnL29KMEUME', 'The Amazing Judo Skills of Shohei Ono. Top 15 Legendary Ippons', 'Top Judokas', 2023014, '7:19', 'r'],
  ['judo', 'Ge-vsGOnsPs', 'Judo’s elite | Men’s -73kg Final | Tokyo 2020 Replays', 'Olympic Games', 1743627, '30:39', 'o'],
  ['judo', '-4AbSJJ2OPA', 'Yasuyuki Muneta was built differently', 'Grappler Kingdom', 2465261, '5:37', 'r'],
  ['judo', '0kuHKCDtY9g', 'Japan vs South Korea World Judo Team Championships 2015 - Astana', 'World of judo', 3701989, '39:41', 'r'],
  ['judo', 'KFhiz7dcEkM', '5 basic judo throws everyone should know', 'Shintaro Higashi', 4888287, '2:40', 'c'],
  ['ir', 'mNN6yq1wgwE', 'Jordan Burroughs Takes First Ever Loss To An Iranian (Ali Savadkouhi)', 'FloWrestling', 2820520, '10:55', 'f'],
  ['ir', 'GANI9GSMsvw', 'Hassan YAZDANI (IRI) v. D. KURUGLIEV (RUS) | FS 86kg | 2018 World Championships', 'United World Wrestling', 1579418, '9:44', 'o'],
  ['ir', '25LpHMmS6VA', 'DAVID TAYLOR (USA) v. H. YAZDANICHARATI (IRI) // GOLD FS - 86 kg', 'United World Wrestling', 1246898, '8:59', 'o'],
  ['ir', 'ypMPZCiKARk', 'Mojtaba GOLEIJ (IRI) vs. Abdulrashid SADULAEV (AIN) | Seniors World Championships', 'United World Wrestling', 1076396, '9:10', 'o'],
  ['ir', 'EYozmlqBbf0', 'David Taylor vs Hassan Yazdani | Men’s 86kg wrestling gold medal match', 'Olympic Games', 155987, '23:09', 'o'],
  ['ir', 'vwiUlBGkNh8', 'Hassan Yazdani Underhook Study - Setups & Ankle/Knee Picks (Part 1)', 'DPS Breakdowns', 146605, '7:42', 'c'],
  ['ca', 'RRdg44agPoU', 'Vinesh storms in women’s wrestling freestyle 50kg final | Paris 2024', 'Olympic Games', 2407577, '3:04', 'o'],
  ['ca', '-GrrQQ0ufYQ', 'Sushil Kumar v Akzhurek Tanatarov | Men’s Wrestling 66kg Semi-Final | London 2012', 'Olympic Games', 7350601, '13:50', 'o'],
  ['ca', 'ViRQPIUyhs4', 'T. Yonemitsu vs S. Kumar | Men’s Wrestling Freestyle 66kg Final | London 2012', 'Olympic Games', 4137594, '10:40', 'o'],
  ['ca', 'EQ72r1786Eo', 'Yogeshwar Dutt Wins Freestyle 60kg Bronze v Ri Jong Myong - London 2012', 'Olympic Games', 10268567, '10:43', 'o'],
  ['ca', 'uCONMxajpdc', 'INDIA’S GIANT KILLER! Vishvajit MORE takes out a world champion', 'United World Wrestling', 192541, '10:07', 'o'],
  ['ca', '60J9WN2oWoA', 'Akzhol MAKHMUDOV (KGZ) was down 6-0 with :30 left', 'United World Wrestling', 103669, '10:17', 'o'],
  ['ca', '1o107jihfsg', 'Why Mud Wrestlers Give Up Everything For An Ancient Sport | Still Standing', 'Business Insider', 6372496, '10:05', 'o'],
  ['mk', 'I_QDYXgZ14o', 'This Is How POWERFUL Mongolian Wrestlers Fight', 'Топ Атлета', 2955276, '6:11', 'r'],
  ['mk', 'fMUasNu3_sY', 'I Visited The Giants From (Inner) Mongolia - Strength Unknown Bökh', 'Martins Licis', 2803155, '18:21', 'c'],
  ['mk', '8tW7YINWpXw', 'Genghis Khan’s Favorite Sport | Naadam Bökh', 'Hidden Treasure Mongolia', 351561, '5:21', 'c'],
  ['mk', '0KBcNYlRzNA', 'The country no one expected to dominate sumo', 'Sam Ellis', 629888, '14:45', 'c'],
  ['mk', 'ewbg9xwXAM8', 'Best Moments in Ssireum: Epic Comeback Highlights', 'posttrendis', 1992529, '10:11', 'r'],
  ['mk', 'qdI-d9wPM5U', 'LEARNING TRADITIONAL KOREAN WRESTLING', '말왕TV', 897192, '10:18', 'c'],
  ['dag', 'JuBBIJ7adjM', 'Khabib Nurmagomedov vs Conor McGregor | FULL FIGHT', 'UFC', 111890631, '19:33', 'o'],
  ['dag', 'GMufYaGHltY', 'I met wrestlers of Dagestan (Islam Makhachev, Khabib, Umar)', 'Joe HaTTab', 19330594, '20:47', 'c'],
  ['dag', 'Zse9ziOUgLk', 'Demetrious Johnson Trains w/ KHABIB & ISLAM MAKHACHEV!', 'Mighty', 14499840, '43:59', 'c'],
  ['dag', 'ma1Y9ZnY69g', 'Khabib Nurmagomedov Teaches His Secret Technique - How To "Smesh"', 'Bernardo Faria BJJ Fanatics', 7809750, '8:53', 'c'],
  ['dag', 'CfF56gILmc0', '2-3 days in Dagestan with Islam Makhachev | ENG SUBS', 'UFC Eurasia', 7442566, '24:09', 'o'],
  ['dag', 'tAvpXLeEZjw', 'The Dagestan Chronicles – Khabib Nurmagomedov in Sildi with Father Abdulmanap', 'Anatomy of a Fighter', 5676195, '12:51', 'c'],
  ['jb', 'Ou44LFmOACI', '5 Minutes Of Unstoppable Jordan Burroughs Double Legs', 'United World Wrestling', 599636, '5:05', 'o'],
  ['jb', 'bvPUSWbczSw', 'Jordan Burroughs Blast Double Breakdown', 'RUDIS', 501079, '5:12', 'c'],
  ['jb', 'v1hKWYRuGVg', 'Jordan Burroughs (USA) vs Mohammad Nokhodilarimi (IRI) - Final // Worlds 2022 // 79kg', 'United World Wrestling', 1252267, '9:47', 'o'],
  ['jb', 'tVkNK_FPkHM', '74 KG Round 2 - Jordan Burroughs (USA) vs Yunseok Lee (KOR)', 'USA Wrestling', 6716, '7:29', 'o'],
  ['jb', 'RoxUrlfsPog', 'Burroughs Wins Men’s Wrestling Freestyle 74kg Gold - London 2012', 'Olympic Games', 1083934, '9:33', 'o'],
  ['jb', 'Ekvg_I1syHA', 'Kyle Dake SHOCKS Jordan Burroughs at Olympic wrestling trials', 'NBC Sports', 4273549, '15:15', 'o'],
  ['jb', 'p5asw0AV0p0', 'Jordan Burroughs USA vs Ben Askren NCAA - 2019 Beat the Streets', 'USA Wrestling', 3368348, '9:07', 'o'],
  ['jb', 'xk333acmZno', 'Jordan BURROUGHS (USA) df. K. TSABOLOV (RUS) | FS 74 kg | GOLD', 'United World Wrestling', 1380426, '10:44', 'o'],
  ['jb', 'SI-n7_-cVu8', 'Jordan Burroughs Documentary: My Name Is Jordan', 'FloWrestling', 1076382, '57:15', 'f'],
  ['jb', 'Q1tAf6gbRvM', 'Why Wrestler Jordan Burroughs Hasn’t Transitioned Into MMA', 'PowerfulJRE', 1353436, '7:54', 'c'],
  ['oly', '0q4-YtB2eFU', '10 minutes of insane takedowns in men’s freestyle wrestling!', 'Olympic Games', 1633870, '9:59', 'o'],
  ['oly', 'oVT3-wbL8HU', 'USA’s Rulon Gardner stuns undefeated "Russian Bear" Aleksandr Karelin', 'NBC Sports', 8070260, '13:37', 'o'],
  ['oly', 'LoI6MTFOoFU', 'Sadulaev and Snyder Square off in #WrestleTokyo 97kg Olympic Finals', 'United World Wrestling', 3364523, '8:53', 'o'],
  ['oly', 'BvqexDenC_A', 'Amit Elor makes U.S. Olympic wrestling HISTORY with gold medal win | Paris', 'NBC Sports', 1174765, '7:07', 'o'],
  ['oly', 'H2HXiEG7tzQ', 'Bo BASSETT’s gas tank is endless | 2026 Senior World Finals | Gold | FS 65Kg', 'United World Wrestling', 211319, '10:01', 'o'],
  ['oly', '_0ORaJtETZQ', 'World champ vs. Olympic champ in round one! | Magomed RAMAZANOV (BUL)', 'United World Wrestling', 437482, '8:39', 'o'],
  ['oly', 'Fqi_PGZXz6w', 'Every WRESTLING STYLE Explained In 10 Minutes', 'Plainly Put', 363878, '10:12', 'c'],
  ['greco', '7eLLDc78gn0', '5 Minutes of Crazy Greco-Roman Wrestling Throws', 'United World Wrestling', 1883717, '5:10', 'o'],
  ['greco', 'fXdrca9rvnY', 'The World’s Best Wrestler Aleksandr Karelin’s Unforgettable Match', 'Güreşin Fatih’i', 12972470, '5:43', 'r'],
  ['greco', 'KEE4yOcoHTw', 'The Scariest Monster in Sports History - Alexander Karelin', 'VoteSport', 11604194, '22:41', 'r'],
  ['greco', 'KJ3brKOO4G4', 'Rio Replay: Greco Roman 130kg Gold', 'Olympic Games', 1898978, '15:34', 'o'],
  ['greco', 'wnzsOYamJqY', 'Rio Replay: Men’s Greco Roman 85kg Gold Medal', 'Olympic Games', 2237662, '15:27', 'o'],
  ['greco', 'EjvS_Oj8ycg', 'Epic Throws & Other Big Moves at 2024 NCAAs', 'DPS Breakdowns', 820945, '6:01', 'c'],
  ['ncaa', 'uK_nkaN8pmU', 'Cael Sanderson v. Daniel Cormier: NCAA title match at 184 pounds', 'NCAA Championships', 5610141, '12:36', 'o'],
  ['ncaa', 'zETjp6Dmbpk', 'Spencer Lee vs Nick Suriano: 2018 NCAA title (125 lbs.)', 'NCAA Championships', 1975895, '10:33', 'o'],
  ['ncaa', 'IwfUPELy6HA', 'Gable Steveson vs. Wyatt Hendrickson: 2025 NCAA championship (285)', 'NCAA Championships', 1897673, '15:41', 'o'],
  ['ncaa', 'EpiIsmt4w3o', 'Bo Nickal vs. Myles Martin: 2018 NCAA championships (184 lb.)', 'NCAA Championships', 523939, '6:18', 'o'],
  ['ncaa', 'Xu86-HIsP6I', 'Jax Forrest vs. Ben Davino: 2026 NCAA championship (133 pounds)', 'NCAA Championships', 289473, '13:35', 'o'],
  ['ncaa', '4SD0Rv_qpR8', 'Bo Bassett vs Luke Stanich Part 2!!!', 'FloWrestling', 377775, '11:13', 'f'],
  ['ncaa', 'L33kdxZoqU4', 'Inside the Midwest’s Wrestling Factory', 'RocaSports', 880596, '16:12', 'c'],
  ['bjj', 'kaW71ZyUX80', 'The Greatest Submission Artist – Gordon Ryan', 'VoteSport', 13031689, '25:21', 'r'],
  ['bjj', 'duJendMuh9w', 'Next Gen Submission Master - Mica Galvao', 'VoteSport', 9477147, '24:10', 'r'],
  ['bjj', 'kM2MjDXKwRg', 'Marcus ’Buchecha’ Almeida vs Gordon Ryan - 2019 ADCC World Championships', 'FloGrappling', 2511296, '32:01', 'f'],
  ['bjj', 'qvL7XLUxvAE', 'THE GREATEST ADCC MATCH OF ALL TIME: Kron Gracie vs Garry Tonon', 'stuartcooperfilms', 1292748, '5:29', 'c'],
  ['bjj', 'gLNq_nu3YRg', 'Kade Ruotolo vs Mica Galvão | 2022 ADCC World Championships', 'FloGrappling', 1251492, '18:48', 'f'],
  ['bjj', 'eTUcQRFJlGU', 'When BJJ Meets Wrestling | Musumeci vs. Brooks | Full Fight', 'ONE Championship', 5543404, '11:30', 'o'],
  ['bjj', 'LrzJQeoCkCc', 'Masakazu Imanari vs. Mikey Musumeci | ONE Championship Full Fight', 'ONE Championship', 4174045, '5:09', 'o'],
  ['mma', 'PRIIMyTrCaE', 'Why Islam Makhachev is a Wrestling Genius', 'CageClassics', 473665, '6:15', 'c'],
  ['mma', 'lAVP4s8eo8U', 'Khabib Nurmagomedov Takedown Techniques Breakdown', 'Sonny Brown', 659811, '10:28', 'c'],
  ['mma', 'SIirdtXkaHo', 'Khabib Nurmagomedov - Every single Takedown in his entire MMA Career', 'samuel charwick MMA', 607342, '15:14', 'r'],
  ['mma', 'MZzRKwbuT6Y', 'Khabib Nurmagomedov’s 7 BEST Grappling Tactics', 'Jeff Chan MMAShredded', 530756, '6:34', 'c'],
  ['mma', 'nexqWbOWacY', 'Conor v Khabib - MMA Takedown Breakdown', 'Combat Life', 489519, '10:51', 'c'],
  ['mma', 'T3ZmS5zxFEA', 'BJJ Scout: Conor McGregor Study - Takedown Defence', 'BJJSCOUT', 634697, '7:26', 'c'],
  ['sumo', 'm12naI8AWk4', 'Takanoyama Shuntarō’s Best Finishes - Technique Breakdown', 'Don Don', 10206535, '10:33', 'c'],
  ['sumo', 'rcT5AtFa67k', 'Hakuho Shō "The Best Sumo of All Time" Yokozuna Highlights', 'Noqueando MMA', 3080977, '11:52', 'r'],
  ['sumo', '6RVTLgT7K6A', 'Most Savage Technique in Sumo - Tsuridashi - Tochinoshin', 'Don Don', 2667478, '11:02', 'c'],
  ['sumo', 'MrpSIEgvPHM', 'Greatest Rivalries in Sumo Wrestling - Asashoryu vs Hakuho - Part 1', 'Don Don', 798362, '11:47', 'c'],
  ['sumo', 'Cj_QyxPZE8M', 'Sumo Wrestling 101 | National Geographic', 'National Geographic', 959265, '2:07', 'o'],
  ['tech', 'A8ys3e6w69Q', 'John Smith teaches his legendary low single | 6x World & Olympic Champion', 'FloWrestling', 720679, '5:28', 'f'],
  ['tech', 'h5kspyLJlbY', 'The Wrestling Video I Wish I Had Day One | Wrestling Fundamentals', 'Systematic Wrestling', 530378, '9:44', 'c'],
  ['tech', 'LsxnzFXJBPY', '5 Wrestling Tricks to Win More Matches', 'Cayden Henschel', 1249215, '10:49', 'c'],
  ['tech', 'f6o0MecKxOU', 'The Dagestani Drag. For those who hate to shoot.', 'Wrestling University', 1396497, '1:24', 'c'],
  ['sub', 'ri38HER7Y68', 'Should everyone start wrestling like Bo Bassett?', 'Purler Wrestling', 0, '5:40', 's'],
  ['sub', 'O2wkYIEJn7U', 'This LEVEL CHANGE drill will fix your leg attacks', 'Purler Wrestling', 0, '2:00', 's'],
  ['sub', '-T80wxYt6GA', 'Stance Secrets You Better Know', 'Purler Wrestling', 0, '1:31', 's'],
  ['sub', 'owRsB-ZkRAc', 'Exactly HOW to develop your personal Wrestling Style', 'Purler Wrestling', 0, '5:57', 's'],
  ['sub', 'FcQVGAA41aM', 'Arm Throw From Bad Shot', 'Cary Kolat', 0, '0:52', 's'],
  ['sub', 'B2NxrjvWyoA', 'Fireman’s Carry - Cary Kolat Wrestling Moves', 'Cary Kolat', 0, '0:54', 's'],
  ['sub', 'NHWDqs5aXwQ', 'Duck Under to Lift - Cary Kolat Wrestling Moves', 'Cary Kolat', 0, '1:41', 's'],
  ['sub', 'RN5C2_bqWxQ', '2 on 1 Far Ankle Pick - Cary Kolat Wrestling Moves', 'Cary Kolat', 0, '0:56', 's'],
  ['sub', '4gr9raLisxg', '3/4 Nutcracker Crunch - Cary Kolat Wrestling Moves', 'Cary Kolat', 0, '1:40', 's'],
  ['doc', 'UCQ5pQV-cYc', 'VIXX, BTS – Korean Wrestling (Ssireum) Final | 2016 Idol Star Championships', 'TV-People (MBC)', 18159498, '6:39', 'o'],
  ['doc', 'x9ylYY8TadY', '[ENG SUB] [BANGTAN BOMB] The Challenge of Ssireum (Korean Wrestling) - BTS', 'BangBangtan TV', 34676, '2:11', 'o'],
  ['doc', '6ndqIOyiokI', '[ENG] Ssireum for total beginners | Ssireum Guide Ep.1', '대한씨름협회', 8550, '10:00', 'o'],
  ['doc', 'B9xZXsOrL6I', 'A French girl and a German girl entered a Korean Ssireum Competition!!', '독한샘 Dokhan Sam', 38271, '10:01', 'c'],
  ['doc', 'I1bKrrdBGTM', 'The 10,000-Calorie Diet: This is What Sumo Wrestlers Eat', 'VICE Asia', 35380111, '11:47', 'o'],
  ['doc', 'UxhKb-zZoWE', 'Sumo | National Geographic', 'National Geographic', 6558477, '2:07', 'o'],
  ['doc', '2ugZjOmFZSI', 'The Truth About Sumo Wrestling', 'Phannypackster', 4784488, '15:35', 'c'],
  ['doc', 'cS_lzYjLgYA', 'I Lived in a Sumo House for a Day (10,000 calorie diet, fights, sleepover...)', 'Yes Theory', 4386773, '26:18', 'c'],
  ['doc', 'OGC7AqTBoQg', 'A day in the lives of sumo wrestlers', 'The Japan Times', 2786186, '7:27', 'o'],
  ['doc', 'Jv__i3IQIT0', 'Strongman Survives Sumo Wrestler Lifestyle For 72 hours', 'Martins Licis', 2333129, '26:36', 'c'],
  ['doc', 'EQSEW1NFRwo', 'Grand Sumo: The Beauty of Tradition', 'Akira Yoshimura', 1595289, '39:08', 'r'],
  ['doc', '_sGedOP4vY8', 'The Dark Side of Sumo Wrestling', 'VICE Asia', 597140, '18:40', 'o'],
  ['doc', 'Je3y80b9_QA', 'The dark secrets of sumo wrestling | Unreported World', 'Unreported World', 467089, '23:45', 'o'],
  ['doc', 'Q9Vt6NGBVBc', 'What is sumo, and why is it so popular? - Lee Thompson', 'TED-Ed', 189680, '5:38', 'o'],
  ['doc', 'O6d8wgYj7q4', 'How a Tiny Russian Republic Became a Fight Factory', 'VICE News', 1247556, '12:12', 'o'],
  ['doc', 'ifhu_4XUnHU', 'I ACTUALLY Went to Dagestan... (it’s not how they said it would be)', 'Anthony Hunter', 4377000, '50:10', 'c'],
  ['doc', '6n461Vx88Ao', 'Meeting Dagestan’s Wrestling Legends | Khabib, Islam Makhachev & Umar Nurmagomedov', 'Joe HaTTab English', 6080, '14:54', 'c'],
  ['doc', 'l6USUAIKJls', 'Khabib Nurmagomedov: Dagestan, MMA, UFC, Islam, Conor, Fedor | Lex Fridman Podcast', 'Lex Fridman', 2295310, '3:12:58', 'c'],
  ['doc', 'tHATh63xdh8', 'Wrestling in Iran', 'Journeys with David Adams', 52230, '6:18', 'c'],
  ['doc', 's4rRfYTyyRU', 'Women Are Breaking Into This Sport After 2,000 Years', 'VICE News', 67017, '11:16', 'o'],
  ['doc', '_2oxYrAt5RQ', 'Larry Wheels goes "Desi" - Akhada Wrestling, Mudgar & the Largest Thaali', 'MuscleBlaze', 2000092, '14:25', 'c'],
  ['doc', 'AEIdVOnCQaY', 'What Do Mongol Wrestlers Eat in a Day! A Day with the Giant Wrestlers!', 'ARTGER', 1195219, '28:30', 'c'],
  ['doc', '4cwSLocP_XM', 'Mongolia’s Warrior Games: Wrestling and Archery at Naadam', 'Cloth Map', 163409, '13:15', 'c'],
  ['doc', 'Qfp1pmvFidw', 'Mongolian Wrestling in BÖKH', 'NOWNESS', 119417, '3:54', 'o'],
  ['doc', 'jx-tVZ2iztk', 'Training Mongol National Bokh -- ft. Coach Usukh-Ireedui', 'The Wandering Warrior', 13636, '23:38', 'c'],
  ['talk', 'gp-hWr-opUc', 'The Rules of Freestyle Wrestling - EXPLAINED!', 'Ninh Ly', 389904, '4:35', 'c'],
  ['talk', 'vpKX9NvZjZo', 'The Rules of Greco Roman Wrestling - EXPLAINED!', 'Ninh Ly', 326129, '5:13', 'c'],
  ['talk', 'oTUIqflVeNo', 'THREE Techniques Team Japan Used to DOMINATE the 2024 Olympics', 'Systematic Wrestling', 52261, '5:38', 'c'],
  ['talk', 'VVxhlP0hgT8', 'Rei Higuchi ARM DRAG Breakdown', 'Bradley Fiorito (Wrestling Mastery)', 53594, '12:36', 'c'],
  ['talk', 'I8SoawLCiLw', 'THIS IS WHAT 200 IQ WRESTLING LOOKS LIKE | Studying Yazdani', 'Systematic Wrestling', 17102, '4:33', 'c'],
  ['talk', 'Y1XAKQL2gww', 'THIS ONE CONCEPT WILL IMPROVE YOUR WRESTLING 10X | Studying Sadulaev', 'Systematic Wrestling', 52768, '4:34', 'c'],
  ['talk', 'gU4GqwVn54c', 'Adam Saitiev - Freestyle Wrestling’s Greatest Talent?', 'DPS Breakdowns', 195695, '12:07', 'c'],
  ['talk', 'q-P0XZjuJys', 'Use Snap Downs Like Olympic Champ Magomed Ramazanov', 'Earn Your Gold Medal', 23857, '15:01', 'c'],
  ['talk', 'Lp2-_DHSemU', 'The Strongest Iranian Wrestler Ever (Strength & Conditioning Analysis)', 'PowerTraining', 50023, '7:10', 'c'],
  ['talk', 'QFRoRSfetXg', 'Top 5 Iranian Wrestlers', 'United World Wrestling', 46098, '3:32', 'o'],
  ['talk', 'UOoFeVgx-08', 'Khabib, Henry Cejudo & Kayla Harrison debate Judo vs Wrestling', 'Anatomy of a Fighter', 3168451, '8:33', 'c'],
  ['talk', 'Kspu1Wr-11g', 'LEGENDARY Fighters Explain How SCARY Good Khabib Nurmagomedov Was', 'FightClub', 2510099, '9:32', 'r'],
  ['talk', '98hiovwR4ZA', 'Why Khabib and Islam’s Grappling is so dominant in MMA | A complete grappling analysis', 'MMAI', 14577, '21:16', 'c'],
  ['talk', '04axE4WidO8', 'GSP’s Takedown System EXPLAINED', 'Systematic Wrestling', 180632, '7:11', 'c'],
  ['talk', 'HXlWjbur2-s', 'BJJ vs WRESTLING: Can a 57kg National Team Wrestler BEAT EVERY BJJ Belt?', 'BORETS LAB', 2283921, '8:15', 'c'],
  ['talk', 'xyzk4GkHIRg', 'BJJ vs High Level Wrestler (WHO WINS?)', 'Jeff Chan MMAShredded', 2031456, '5:51', 'c'],
  ['talk', 'ZjfPciYWUCo', 'Real Judo Is TERRIFYING', 'Jesse Enkamp', 3761167, '12:31', 'c'],
  ['talk', '5mPsnYN88Ek', 'Kurt Angle wins Olympic gold in 1996 with a broken neck', 'NBC Sports', 8462176, '8:49', 'o'],
  ['talk', 'p5lVt8xmtvk', 'Joe Analyzes Sumo Wrestling', 'PowerfulJRE', 920653, '6:16', 'c'],
];
const ASIA100_SRC = { o: ['공식', '#2ED47A'], f: ['공식·신고 잦음', '#E8B53A'], c: ['분석·강좌', '#6FA8FF'], r: ['모음·재업로드', '#FF6B5A'], s: ['내 구독', '#C38BFF'] };
let asia100Cat = '';

function asia100Views(n) { return !n ? '' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n); }

function asia100Panel() {
  const esc2 = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const count = id => ASIA100.filter(v => v[0] === id).length;
  const chips = [['', '전체', ASIA100.length], ...ASIA100_CATS.map(([id, name]) => [id, name, count(id)])]
    .map(([id, name, n]) => `<button type="button" class="filter ${asia100Cat === id ? 'on' : ''}" data-a100-cat="${id}" style="font-size:11px">${esc2(name)} <span class="small">${n}</span></button>`).join('');
  const cats = ASIA100_CATS.filter(([id]) => !asia100Cat || asia100Cat === id);
  const rows = cats.map(([id, name, why]) => {
    const list = ASIA100.filter(v => v[0] === id);
    return `<div class="sectionhead" style="margin:14px 0 6px"><h3 style="margin:0;font-size:14px">${esc2(name)}</h3><span class="small">${esc2(why)}</span></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px">${list.map(([, vid, title, ch, views, len, src]) => {
      const url = 'https://www.youtube.com/watch?v=' + vid, [srcName, srcCol] = ASIA100_SRC[src];
      return `<article style="display:flex;gap:9px;border:1px solid var(--line);background:var(--panel);border-radius:10px;padding:8px;min-width:0">
        <a href="${url}" target="_blank" rel="noopener noreferrer" style="flex:none;position:relative"><img src="https://i.ytimg.com/vi/${vid}/mqdefault.jpg" alt="" loading="lazy" style="width:112px;aspect-ratio:16/9;object-fit:cover;border-radius:6px;display:block"><span style="position:absolute;right:3px;bottom:3px;background:#000c;color:#fff;font-size:10px;padding:0 4px;border-radius:3px">${esc2(len)}</span></a>
        <div style="min-width:0;display:flex;flex-direction:column;gap:4px;flex:1">
          <a href="${url}" target="_blank" rel="noopener noreferrer" title="${esc2(title)}" style="font-size:12px;font-weight:600;color:var(--text);line-height:1.3;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc2(title)}</a>
          <span class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc2(ch)}${views ? ' · ' + asia100Views(views) + ' views' : ''}</span>
          <div style="display:flex;gap:5px;align-items:center;margin-top:auto;flex-wrap:wrap"><span style="font-size:10px;border:1px solid ${srcCol};color:${srcCol};border-radius:5px;padding:0 5px">${srcName}</span>
          <button type="button" class="btn primary" style="padding:3px 8px;font-size:11px" data-a100-go="${url}">⬇ 이 링크로 시작</button>
          <button type="button" class="btn" style="padding:3px 8px;font-size:11px" data-a100-copy="${url}">링크 복사</button></div>
        </div></article>`;
    }).join('')}</div>`;
  }).join('');
  return `<section class="panel" id="asia100"><div class="sectionhead" style="margin-top:0"><h2>🎬 영어권 시청자용 영상 후보 ${ASIA100.length}</h2><span class="small">2026-12-22 수집 · 조회수는 그때 기준</span></div>
    <p class="small" style="margin:0 0 8px">레슬링·그래플링 영상 중 영어권 팬이 많이 본 것과 아시아 선수 경기를 골랐어요. 프로레슬링(WWE 등)은 뺐어요. ‘⬇ 이 링크로 시작’을 누르면 작업판의 링크 칸에 들어가요.
    <span style="color:#FF6B5A">모음·재업로드</span>는 원래 주인이 아닌 채널이라 받기 전에 원본을 찾아 주세요. <span style="color:#E8B53A">Flo</span>는 저작권 신고가 잦아요.</p>
    <div class="filters" style="display:flex;flex-wrap:wrap;gap:5px">${chips}</div>${rows}</section>`;
}

document.addEventListener('click', e => {
  const cat = e.target.closest('[data-a100-cat]');
  if (cat) {
    asia100Cat = cat.dataset.a100Cat;
    const box = document.getElementById('asia100');
    if (box) box.outerHTML = asia100Panel();
    return;
  }
  const cp = e.target.closest('[data-a100-copy]');
  if (cp) {
    navigator.clipboard?.writeText(cp.dataset.a100Copy).then(() => typeof toast === 'function' && toast('링크를 복사했어요.'), () => {});
    return;
  }
  const go = e.target.closest('[data-a100-go]');
  if (!go) return;
  const url = go.dataset.a100Go;
  navigate(typeof ytLock === 'string' && ytLock ? ytLock : 'yt-asia');
  const fill = tries => {
    let input = document.getElementById('plYlUrl');
    if (!input) { const nb = document.querySelector('[data-pl-ytchange]'); if (nb && tries === 6) nb.click(); }
    input = document.getElementById('plYlUrl');
    if (!input) { if (tries > 0) setTimeout(() => fill(tries - 1), 150); else if (typeof toast === 'function') toast('작업판에서 ＋ 새 링크로 시작을 누른 뒤 링크를 붙여 넣어 주세요.'); return; }
    input.value = url;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus(); input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (typeof toast === 'function') toast('링크를 넣었어요.');
  };
  setTimeout(() => fill(6), 120);
});
