// Asia wrestling 채널(#yt-asia) 소스 탭: 영어권 시청자용 레슬링·그래플링 영상 후보 (처음 100개 + 영어 다큐·해설 추가).
// 2026-12-22 YouTube 검색(인기순·US) + 'wrestling' 검색 + '조던 버로우' 검색 + 내 구독 피드에서 실제 링크만 골랐어요.
// src: o = 공식 채널 · f = 공식이지만 저작권 신고 잦음(Flo) · c = 분석·강좌 채널 · r = 모음·재업로드(다운로드 주의) · s = 내 구독 채널
// views = 수집 당시 조회수 (0 = 확인 안 됨)
const ASIA100_CATS = [
  ['must', '⭐ 꼭 만들 선수', '소스 탭의 "반드시 만들 선수": 사둘라예프·로페스·메랍·심권호. 영어권에서도 이름값 큰 선수.'],
  ['raf', '🔥 RAF (Real American Freestyle)', '지금 영어권에서 가장 뜨거운 레슬링 리그. UFC 스타 vs 올림픽 선수.'],
  ['stars', '🇺🇸 지금 뜨는 미국 스타', '스펜서 리·게이블·스나이더·테일러·보 바셋·애런 브룩스. 아시아 선수와 붙은 경기 우선.'],
  ['finalx', '🏆 2026 Final X', '올해 미국 대표 선발전. 최신이라 영어권 반응이 바로 와요.'],
  ['iv', '🎤 선수 인터뷰·다큐', '나중에 직접 인터뷰할 때 참고할 질문·편집 방식. 경기 직후 인터뷰 위주.'],
  ['jb', '🇺🇸 조던 버로우', '더블레그의 교과서. 아시아 선수와 붙은 경기도 있어요.'],
  ['tech', '📚 기술 강좌', '입문자가 저장하는 영상.'],
  ['sub', '📺 내 구독 채널', 'Purler Wrestling · Cary Kolat (구독 피드).'],
  ['talk', '🎙 영어 해설·분석', '영어 기술 분석·규칙 설명. 영어 대본 참고용으로도 좋아요.'],
  ['oly', '🏅 올림픽·세계선수권', '공식 하이라이트. 누구나 아는 큰 무대.'],
  ['ncaa', '🎓 미국 대학 레슬링(NCAA)', '영어권 레슬링 팬의 중심.'],
  ['greco', '🤸 그레코로만·던지기', '카렐린, 수플렉스. 화면이 큰 기술.'],
  ['mma', '🎯 MMA 레슬링 분석', '하빕·이슬람 테이크다운 분석.'],
  ['jp', '🇯🇵 일본 레슬링', '스사키 유이·히구치 레이. 아시아 선수가 미국 스타를 이기는 장면.'],
  ['ir', '🇮🇷 이란', '야즈다니·골레이즈. 미국 팬과 라이벌 서사가 강해요.'],
  ['ca', '🌏 인도·중앙아시아', '인도·카자흐·키르기스·우즈벡 선수의 올림픽 명장면과 이변.'],
  ['dag', '🏔 다게스탄', '다게스탄 레슬러와 MMA 레슬링 기술.'],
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
  ['dag', 'GMufYaGHltY', 'I met wrestlers of Dagestan (Islam Makhachev, Khabib, Umar)', 'Joe HaTTab', 19330594, '20:47', 'c'],
  ['dag', 'Zse9ziOUgLk', 'Demetrious Johnson Trains w/ KHABIB & ISLAM MAKHACHEV!', 'Mighty', 14499840, '43:59', 'c'],
  ['dag', 'ma1Y9ZnY69g', 'Khabib Nurmagomedov Teaches His Secret Technique - How To "Smesh"', 'Bernardo Faria BJJ Fanatics', 7809750, '8:53', 'c'],
  ['dag', 'CfF56gILmc0', '2-3 days in Dagestan with Islam Makhachev | ENG SUBS', 'UFC Eurasia', 7442566, '24:09', 'o'],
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
  ['mma', 'PRIIMyTrCaE', 'Why Islam Makhachev is a Wrestling Genius', 'CageClassics', 473665, '6:15', 'c'],
  ['mma', 'lAVP4s8eo8U', 'Khabib Nurmagomedov Takedown Techniques Breakdown', 'Sonny Brown', 659811, '10:28', 'c'],
  ['mma', 'SIirdtXkaHo', 'Khabib Nurmagomedov - Every single Takedown in his entire MMA Career', 'samuel charwick MMA', 607342, '15:14', 'r'],
  ['mma', 'MZzRKwbuT6Y', 'Khabib Nurmagomedov’s 7 BEST Grappling Tactics', 'Jeff Chan MMAShredded', 530756, '6:34', 'c'],
  ['mma', 'nexqWbOWacY', 'Conor v Khabib - MMA Takedown Breakdown', 'Combat Life', 489519, '10:51', 'c'],
  ['mma', 'T3ZmS5zxFEA', 'BJJ Scout: Conor McGregor Study - Takedown Defence', 'BJJSCOUT', 634697, '7:26', 'c'],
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
  ['iv', 'O6d8wgYj7q4', 'How a Tiny Russian Republic Became a Fight Factory', 'VICE News', 1247556, '12:12', 'o'],
  ['iv', '6n461Vx88Ao', 'Meeting Dagestan’s Wrestling Legends | Khabib, Islam Makhachev & Umar Nurmagomedov', 'Joe HaTTab English', 6080, '14:54', 'c'],
  ['iv', 'tHATh63xdh8', 'Wrestling in Iran', 'Journeys with David Adams', 52230, '6:18', 'c'],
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
  ['talk', 'Kspu1Wr-11g', 'LEGENDARY Fighters Explain How SCARY Good Khabib Nurmagomedov Was', 'FightClub', 2510099, '9:32', 'r'],
  ['talk', '98hiovwR4ZA', 'Why Khabib and Islam’s Grappling is so dominant in MMA | A complete grappling analysis', 'MMAI', 14577, '21:16', 'c'],
  ['talk', '04axE4WidO8', 'GSP’s Takedown System EXPLAINED', 'Systematic Wrestling', 180632, '7:11', 'c'],
  ['talk', 'HXlWjbur2-s', 'BJJ vs WRESTLING: Can a 57kg National Team Wrestler BEAT EVERY BJJ Belt?', 'BORETS LAB', 2283921, '8:15', 'c'],
  ['talk', 'xyzk4GkHIRg', 'BJJ vs High Level Wrestler (WHO WINS?)', 'Jeff Chan MMAShredded', 2031456, '5:51', 'c'],
  ['talk', '5mPsnYN88Ek', 'Kurt Angle wins Olympic gold in 1996 with a broken neck', 'NBC Sports', 8462176, '8:49', 'o'],
  ['must', 'E8lI1iYAvVk', 'Abdulrashid Sadulaev - Olympic Champion at Age 20! | Athlete Highlights', 'Olympic Games', 992549, '35:06', 'o'],
  ['must', 'BMqaA71eqq8', 'Sadulaev vs. Yasar | Freestyle Wrestling 86kg Gold Medal Bout', 'Olympic Games', 1080554, '15:51', 'o'],
  ['must', 'jOQaBuQ1ygA', 'Crazy ending - Abdulrashid SADULAEV vs Kamran GHASEMPOUR', 'United World Wrestling', 948974, '10:22', 'o'],
  ['must', 'p_34zFqcLno', '86 KG Finals - Abdulrashid Sadulaev (RUS) vs Reineris Salas (CUB)', 'USA Wrestling', 2035672, '3:24', 'o'],
  ['must', 'bTZ5P-YyQK0', 'Mijain Lopez goes out ON A HIGH with record fifth straight gold medal | Paris Olympics', 'NBC Sports', 459578, '7:09', 'o'],
  ['must', 'diEFhbrU_oE', 'R. KAYAALP (TUR) df. M. LOPEZ NUNEZ (CUB) | GR 130 kg | GOLD', 'United World Wrestling', 1138790, '9:22', 'o'],
  ['must', 'OuHYgX9Pfvs', 'Wrestling with my father / My village house tour', 'Merab "The Machine" Dvalishvili', 560010, '23:55', 'o'],
  ['must', 'VVADEAcdW_8', 'Merab Dvalishvili teaches me how to wrestle', 'Nina Drama', 856437, '29:52', 'c'],
  ['must', 'sUvmnO75aB8', 'Sim Kwon-ho [KOR] on his quest for Greco-Roman Wrestling gold', 'Olympic Games', 109880, '7:13', 'o'],
  ['must', 'xnl9aupgy7A', '[ENG SUB] Lessons from Sim Kwon-ho, a Legend of South Korean Wrestling', '초식공룡 정지현 JUNG JI HYUN', 429517, '14:45', 'o'],
  ['raf', 'wkbaWvbQ7IM', 'Arman Tsarukyan and Georgio Poullas WILD fight after RAF 06 match', 'Real American Freestyle Wrestling', 4464153, '8:09', 'o'],
  ['raf', '57toQozqXKs', 'Khamzat Chimaev vs. Arman Tsarukyan - Wrestling Full Match', 'DIMA FF', 5731425, '7:08', 'r'],
  ['raf', 'X20SteWU4cs', 'Arman Tsarukyan vs Tony Ferguson | RAF 10', 'Real American Freestyle Wrestling', 744675, '8:37', 'o'],
  ['raf', 'WzrW4V1mCHE', 'Colby Covington DEFEATS Arman Tsarukyan for RAF Title', 'Real American Freestyle Wrestling', 677548, '8:01', 'o'],
  ['raf', '63tR_PPw-xQ', 'Arman Tsarukyan’s epic UNDEFEATED run in Real American Freestyle wrestling', 'Real American Freestyle Wrestling', 466605, '21:48', 'o'],
  ['raf', 'kfE8X3A93ts', 'Arman Tsarukyan vs Georgio Poulas 2 | The Rematch | RAF 07', 'Real American Freestyle Wrestling', 474152, '10:49', 'o'],
  ['raf', 'C9bmDkrrkMI', 'RAF World Title: Yoel Romero vs Pat Downey | Highlights', 'Real American Freestyle Wrestling', 443191, '10:37', 'o'],
  ['raf', 'SmHeFJSs0d0', 'SHOCKER! UFC legend Holly Holm wrestles world ranked Alejandra Rivera', 'Real American Freestyle Wrestling', 432013, '9:41', 'o'],
  ['raf', 'FPDwDNdlc9A', 'BEN ASKREN details his near-death experience | RAF Wrestling', 'Real American Freestyle Wrestling', 1021052, '7:39', 'o'],
  ['stars', 'H1VLkVWrWYg', 'Another chapter in the epic rivalry | Kyle SNYDER (USA) vs. Abdulrashid SADULAEV', 'United World Wrestling', 1102454, '9:07', 'o'],
  ['stars', 'tE6a_i5q68o', 'Kyle SNYDER (USA) df. Abdulrashid SADULAEV (RUS) | 97Kg | 2017 World Championships', 'United World Wrestling', 3114490, '9:43', 'o'],
  ['stars', 'Ks9kZlhHUts', 'Kyle SNYDER (USA) vs. Akhmed TAZHUDINOV (BRN) | Seniors World Championships', 'United World Wrestling', 1749494, '5:51', 'o'],
  ['stars', 'rwQh3AvRTwA', 'Spencer Lee vs Masanosuke Ono | 2025 FloWrestling Night In America', 'FloWrestling', 562419, '8:55', 'f'],
  ['stars', 'cZuTCMxCIo8', 'Spencer Lee, Higuchi Rei wrangle in a WHITE-KNUCKLE 57kg gold bout | Paris Olympics', 'NBC Sports', 431647, '6:43', 'o'],
  ['stars', 'FPgGNaq2gAE', 'Spencer Lee vs. Brandon Courtney: 2021 NCAA Title (125 lbs.)', 'NCAA Championships', 1275048, '15:53', 'o'],
  ['stars', 'fSXPmihrX3c', 'Gable Steveson wins 125kg wrestling gold AS TIME EXPIRES | Tokyo Olympics', 'NBC Sports', 2401969, '5:11', 'o'],
  ['stars', 'MEENkEE-ExA', 'Heavyweights should NOT be able to move like this | Gable Steveson', 'FloWrestling', 467724, '2:28', 'f'],
  ['stars', 'Dp2zlVQZX5M', 'Gable Steveson vs. Cohlton Schultz: 2022 NCAA final (285 lb.)', 'NCAA Championships', 566639, '12:26', 'o'],
  ['stars', 'm0EnlElJYL4', 'David TAYLOR vs Abdulrashid SADULAEV - Is this the match of the year?', 'United World Wrestling', 506410, '8:38', 'o'],
  ['stars', 'uLcqyM6Heb8', 'David Taylor takes out Olympic & 2x World Champion Hassan Yazdani', 'FloWrestling', 919655, '9:40', 'f'],
  ['stars', 'R43sT9gCvac', '141 lbs Bo Bassett, Virginia Tech vs Luke Stanich, Lehigh', 'FloWrestling', 1099698, '11:01', 'f'],
  ['stars', '15JrmC7dOqY', '65kg - Marcus Blaze vs Bo Bassett | 2025 World Team Trials', 'FloWrestling', 599309, '7:36', 'f'],
  ['stars', 'kMCLQQyLxAk', 'All Access | Bo Bassett’s Legendary 5AM Workout', 'FloWrestling', 1090448, '15:33', 'f'],
  ['stars', 'wC4yiVfPf8M', 'Aaron Brooks SHOCKS David Taylor, taking defending Olympic Champ’s spot in Paris', 'NBC Sports', 192721, '13:43', 'o'],
  ['stars', '8bEPCyy0iBM', 'Aaron Brooks takes down top-seeded Azamat Dauletbekov in Olympic debut', 'NBC Sports', 353700, '7:07', 'o'],
  ['stars', 'k2zN6Y_gE6A', 'Things got HEATED between Aaron Brooks and Zahid Valencia', 'FloWrestling', 547780, '8:18', 'f'],
  ['finalx', '6RpHBo1ZzFI', 'Bo Bassett vs Real Woods Full Series | 2026 Final X', 'FloWrestling', 177716, '19:00', 'f'],
  ['finalx', '-ah2BYUwnyY', '2026 Final X Condensed Replay | Every Point', 'FloWrestling', 38760, '28:21', 'f'],
  ['finalx', 'RVgJscHGBaY', 'Full Series | Spencer Lee vs Luke Lilledahl | 2026 FINAL X', 'FloWrestling', 52979, '22:50', 'f'],
  ['finalx', 'ydIi7WLvUMM', 'Full Series | Marcus Blaze vs Jax Forrest | 2026 FINAL X', 'FloWrestling', 156617, '27:19', 'f'],
  ['finalx', 'qqWyJYNCYyk', 'Kyle Dake vs Zahid Valencia | Full Series | 2026 FINAL X', 'FloWrestling', 45056, '32:58', 'f'],
  ['finalx', 'cOQxJhAzxVg', 'Kyle Snyder vs Stephen Buchanan | Full Series | 2026 FINAL X', 'FloWrestling', 41406, '28:50', 'f'],
  ['iv', 'oiXLhPHqmQ4', 'Masanosuke Ono After Defeating Spencer Lee', 'FloWrestling', 43407, '3:45', 'f'],
  ['iv', 'jG7NYyr4ppw', 'Bo Bassett On First NCAA Loss, Bounce Back Major Over #7 Raney', 'FloWrestling', 139377, '6:38', 'f'],
  ['iv', '8PTfcrpbbb4', 'Spencer Lee Wins Worlds On Torn ACL', 'FloWrestling', 60468, '6:51', 'f'],
  ['iv', '7iqGwCJcMK0', 'Emotional David Taylor Immediately After Final Match Of His Career', 'FloWrestling', 39463, '15:13', 'f'],
  ['iv', 'k8QAKApKehI', 'David Taylor After Wyatt Hendrickson’s Historic Upset', 'FloWrestling', 91427, '14:20', 'f'],
  ['iv', 'TcKg5mECoZg', 'Amit Elor Exclusive Interview After Winning Olympic Gold', 'FloWrestling', 27561, '10:26', 'f'],
  ['iv', 's0V2ztWQs0M', 'Kyle Dake Exclusive Interview After Winning Olympic Bronze', 'FloWrestling', 17525, '11:58', 'f'],
  ['iv', '7fZ1_oWCfIQ', 'Ben Askren Reflects On His Final Wrestling Match & Retirement', 'FloWrestling', 15034, '14:38', 'f'],
  ['iv', 'mj9DL9Nz0Bg', 'Kyler Larkin Moments After Pinning Bo Bassett at National Duals', 'FloWrestling', 62957, '2:34', 'f'],
  ['iv', 'OSSMN41FoaE', 'JRE MMA Show #172 with Gable Steveson', 'PowerfulJRE', 635685, '2:16:21', 'c'],
  ['iv', 'ziAVn78-2Xk', 'Can Anyone Stop Spencer Lee? | Iowa Wrestling | On the Mat', 'Big Ten Network', 765245, '20:18', 'o'],
  ['iv', 'R7pqTITUm7c', 'Spencer Lee And Austin Desanto: Wrestletown, USA | Full Film', 'FloWrestling', 675537, '59:53', 'f'],
  ['tech', '7LcTzACQ7Lo', 'Single Leg Seatbelt Toss - Cary Kolat Wrestling Moves', 'Cary Kolat', 2723666, '1:06', 'c'],
  ['tech', 'wxNAEByjOoA', 'Double Leg Takedown: Basic Neutral Wrestling for Beginners', 'Fundamental Wrestling', 1057886, '1:22', 'c'],
  ['tech', '8-GQz5nREsM', 'Top 5 Wrestling Moves *PINS*', 'Cayden Henschel', 1212095, '7:00', 'c'],
  ['tech', 'n2ZdZ-JiiUw', 'David Taylor Ankle Pick Study', 'DPS Breakdowns', 368198, '10:19', 'c'],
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
  return `<section class="panel" id="asia100"><div class="sectionhead" style="margin-top:0"><h2>🎬 영어권 레슬링 영상 후보 ${ASIA100.length}</h2><span class="small">2026-12-22 수집 · 조회수는 그때 기준 <button type="button" class="btn" style="padding:3px 8px;font-size:11px" data-a100-seed>작업판에 20개 만들기</button></span></div>
    <p class="small" style="margin:0 0 8px">영어권에서 지금 뜨는 레슬링 경기·기술·선수 인터뷰만 골랐어요. 스모·씨름·유도·주짓수·프로레슬링은 뺐어요. ‘⬇ 이 링크로 시작’을 누르면 작업판의 링크 칸에 들어가요.
    <span style="color:#FF6B5A">모음·재업로드</span>는 원래 주인이 아닌 채널이라 받기 전에 원본을 찾아 주세요. <span style="color:#E8B53A">Flo</span>는 저작권 신고가 잦아요.</p>
    <div class="filters" style="display:flex;flex-wrap:wrap;gap:5px">${chips}</div>${rows}</section>`;
}


// 작업판에 미리 만들 20개 (Asia wrestling · 하이라이트·기술 위주). 브라우저마다 한 번 자동으로, 이미 있는 영상은 건너뜀
const ASIA100_BOARD = ['H1VLkVWrWYg','R43sT9gCvac','rwQh3AvRTwA','cZuTCMxCIo8','fSXPmihrX3c','wC4yiVfPf8M','8bEPCyy0iBM','X20SteWU4cs','WzrW4V1mCHE','Ks9kZlhHUts',
  'Ou44LFmOACI','0q4-YtB2eFU','7eLLDc78gn0','jOQaBuQ1ygA','bTZ5P-YyQK0','MEENkEE-ExA','m0EnlElJYL4','Bhrri5-HqT8','oiXLhPHqmQ4','xnl9aupgy7A'];
function asia100Seed(manual) {
  if (typeof db !== 'object' || !db || !Array.isArray(db.ideas) || typeof persist !== 'function') return 0;
  const have = new Set(db.ideas.filter(i => i.ytChannel === 'yt-asia').flatMap(i => (String(i.sources || '').match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([\w-]{11})/g) || []).map(m => m.slice(-11))));
  const now = Date.now(); let n = 0;
  ASIA100_BOARD.forEach((vid, k) => {
    const v = ASIA100.find(x => x[1] === vid); if (!v || have.has(vid)) return;
    const [cat, , title, ch, views, len] = v, catName = (ASIA100_CATS.find(c => c[0] === cat) || [])[1] || '';
    db.ideas.push({ id: 'asia100-' + vid, title, note: `영어권 레슬링 후보 · ${catName}\n원본 · ${title} (${ch} · ${len}${views ? ' · ' + asia100Views(views) + ' views' : ''})`,
      sources: 'https://www.youtube.com/watch?v=' + vid, preferredChannel: 'youtube', ytChannel: 'yt-asia', ytFormat: 'shorts', sample: false, created: now - k, ytStarted: now - k });
    n++;
  });
  try { localStorage.setItem('fieldnote-asia100-seeded-2', '1'); } catch (_) {}
  if (n) { persist(); if (typeof render === 'function') render(); }
  if (typeof toast === 'function' && (n || manual)) toast(n ? `Asia wrestling 작업판에 새 작업 ${n}개를 만들어 뒀어요.` : '20개 모두 이미 작업판에 있어요.');
  return n;
}
(function () {
  let seeded; try { seeded = localStorage.getItem('fieldnote-asia100-seeded-2'); } catch (_) {}
  if (seeded) return;
  let waited = 0;
  const ready = () => typeof db === 'object' && db && Array.isArray(db.ideas) && typeof cloud === 'object' && !cloud.booting && (!cloud.on || cloud.loaded || (cloud.state === 'offline' && waited > 16));
  const t = setInterval(() => { waited++; if (ready()) { clearInterval(t); asia100Seed(false); } else if (waited > 120) clearInterval(t); }, 500);
})();

document.addEventListener('click', e => {
  if (e.target.closest('[data-a100-seed]')) { asia100Seed(true); return; }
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
