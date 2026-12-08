import type { PageFacts } from '../../src/detect/title.ts';

export type TitleCase = { facts: PageFacts; title: string; episode?: number; confident?: boolean };

const page = (url: string, documentTitle: string, extra: Partial<PageFacts> = {}): PageFacts => ({
	url,
	documentTitle,
	headings: [],
	...extra,
});

/**
 * Page titles as real sites write them. The first block was recorded from the sites AniSub was tested on;
 * the rest follow the formats of other common anime sites and official channels.
 */
export const TITLE_CASES: TitleCase[] = [
	{
		facts: page('https://reanime.cz/watch/hotel-inhumans-season-2-33x8zs?ep=1&lang=sub', 'HOTEL INHUMANS Season 2 - Episode 1 | Re:ANIME', {
			ogTitle: 'Watch HOTEL INHUMANS Season 2 Episode 1 Online Free | Re:ANIME',
			siteName: 'Re:ANIME',
			headings: ['Watch HOTEL INHUMANS Season 2 Episode 1'],
		}),
		title: 'HOTEL INHUMANS Season 2',
		episode: 1,
	},
	{
		facts: page(
			'https://reanime.cz/watch/so-what-s-wrong-with-getting-reborn-as-a-goblin-5ykheh?ep=2&lang=sub',
			"So What's Wrong with Getting Reborn as a Goblin? - Episode 2 | Re:ANIME",
			{ ogTitle: "Watch So What's Wrong with Getting Reborn as a Goblin? Episode 2 Online Free | Re:ANIME", siteName: 'Re:ANIME' },
		),
		title: "So What's Wrong with Getting Reborn as a Goblin?",
		episode: 2,
	},
	{
		facts: page('https://anime.uniquestream.net/watch/cWhGKg06/HOTEL-INHUMANS', 'HOTEL INHUMANS Episode 10 · AnimeStream', {
			ogTitle: 'HOTEL INHUMANS Episode 10',
			siteName: 'AnimeStream',
			headings: ['HOTEL INHUMANS: E10 - Birthday Song 1'],
			seasonHint: 2,
		}),
		title: 'HOTEL INHUMANS Season 2',
		episode: 10,
	},
	{
		facts: page(
			'https://anime.uniquestream.net/watch/EHVrNB5D/So-Whats-Wrong-with-Getting-Reborn-as-a-Goblin',
			"So What's Wrong with Getting Reborn as a Goblin? Episode 10 · AnimeStream",
			{ headings: ["So What's Wrong with Getting Reborn as a Goblin?: E10 - So What's Wrong with a Noble Picking a Fight with Me?"] },
		),
		title: "So What's Wrong with Getting Reborn as a Goblin?",
		episode: 10,
	},
	{
		facts: page('https://anime.uniquestream.net/series/NzCTSBgz/Kaiju-No-8', 'Watch Kaiju No. 8 · AnimeStream', {
			ogTitle: 'Kaiju No. 8',
			siteName: 'AnimeStream',
		}),
		title: 'Kaiju No. 8',
		confident: false,
	},
	{
		facts: page(
			'https://anipm.pk/anime/jujutsu-kaisen-2nd-season-6542-vizctt?ep=e1.k3ILst5QD4RCs7ZAdbUvxWRVivb9VFXskb0E0xROyI2QjA',
			'Jujutsu Kaisen 2nd Season · ani.pm',
			{ ogTitle: 'Jujutsu Kaisen 2nd Season · ani.pm', siteName: 'ani.pm', headings: ['1.Hidden Inventory'], anilistId: 145064 },
		),
		title: 'Jujutsu Kaisen 2nd Season',
		episode: 1,
	},
	{
		facts: page(
			'https://anipm.pk/anime/kusuriya-no-hitorigoto-3rd-season-8838-ohasen',
			'Watch Kusuriya no Hitorigoto 3rd Season English Sub & Dub Online Free · ani.pm',
			{ siteName: 'ani.pm', activeEpisodeText: 'Episodes10' },
		),
		title: 'Kusuriya no Hitorigoto 3rd Season',
		confident: false,
	},
	{
		facts: page('https://anipm.pk/anime/jujutsu-kaisen-1103-abbskt', 'Watch JUJUTSU KAISEN English Sub & Dub Online Free · ani.pm', {
			activeEpisodeText: '01Episode 1Now playing23:56DUBHidden Inventory',
		}),
		title: 'JUJUTSU KAISEN',
		episode: 1,
	},
	{
		facts: page(
			'https://mkissa.to/anime/3Y5YdwDQrGBsYdKNp/p-1-sub',
			'Mezametara Saikyou Soubi to Uchuusen-mochi datta node, Ikkodate Mezashite Youhei to shite Jiyuu ni Ikitai Ep. 1 · MKissa',
		),
		title: 'Mezametara Saikyou Soubi to Uchuusen-mochi datta node, Ikkodate Mezashite Youhei to shite Jiyuu ni Ikitai',
		episode: 1,
	},
	{
		facts: page('https://mkissa.to/anime/kibfyvtiFpKCGGoSD/p-12-sub', 'Sousou no Frieren 2nd Season Ep. 12 · MKissa'),
		title: 'Sousou no Frieren 2nd Season',
		episode: 12,
	},
	// formats of other common sites
	{
		facts: page('https://anitaku.to/sousou-no-frieren-episode-3', 'Sousou no Frieren Episode 3 English Subbed at Gogoanime'),
		title: 'Sousou no Frieren',
		episode: 3,
	},
	{
		facts: page(
			'https://hianime.to/watch/frieren-beyond-journeys-end-18542?ep=107257',
			"Watch Frieren: Beyond Journey's End Episode 3 English Sub/Dub online Free on HiAnime.to",
		),
		title: "Frieren: Beyond Journey's End",
		episode: 3,
	},
	{
		facts: page('https://animepahe.ru/play/abc/def', 'Sousou no Frieren Ep. 3 :: animepahe'),
		title: 'Sousou no Frieren',
		episode: 3,
	},
	{
		facts: page('https://aniwave.to/watch/frieren-beyond-journeys-end.x1y2/ep-3', "Watch Frieren: Beyond Journey's End Episode 3 Online in HD | Aniwave"),
		title: "Frieren: Beyond Journey's End",
		episode: 3,
	},
	{
		facts: page('https://kaa.mx/frieren-beyond-journeys-end-1234/ep-3-abcdef', "Frieren: Beyond Journey's End - Episode 3 - KickAssAnime"),
		title: "Frieren: Beyond Journey's End",
		episode: 3,
	},
	{
		facts: page('https://animekai.to/watch/sousou-no-frieren-qz7x#ep=3', 'Watch Sousou no Frieren Episode 3 English Sub/Dub online Free on AnimeKAI'),
		title: 'Sousou no Frieren',
		episode: 3,
	},
	{
		facts: page('https://www.youtube.com/watch?v=abc', "Frieren: Beyond Journey's End - Episode 3 [English Sub] | Muse Asia - YouTube"),
		title: "Frieren: Beyond Journey's End",
		episode: 3,
	},
	{
		facts: page('https://www.youtube.com/watch?v=def', '『葬送のフリーレン』第3話「人を殺す魔法」 - YouTube'),
		title: '葬送のフリーレン',
		episode: 3,
	},
	{
		facts: page('https://www.youtube.com/watch?v=ghi', '【第十二話】葬送のフリーレン - YouTube'),
		title: '葬送のフリーレン',
		episode: 12,
	},
	{
		facts: page('https://example-anime.cc/watch/one-piece-episode-1100', 'One Piece Episode 1100 English Subbed - Example Anime'),
		title: 'One Piece',
		episode: 1100,
	},
	{
		facts: page('https://example.cc/v/dandadan-2nd-season-3', 'Dandadan 2nd Season Episode 3 | AnimeSite'),
		title: 'Dandadan 2nd Season',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/re-zero-s3-ep-5', 'Re:ZERO -Starting Life in Another World- Season 3 Episode 5 | AnimeSite'),
		title: 'Re:ZERO -Starting Life in Another World- Season 3',
		episode: 5,
	},
	{
		facts: page('https://example.cc/watch/solo-leveling-s2/4', 'Ore dake Level Up na Ken Season 2: Arise from the Shadow - Episode 4 - AnimeSite'),
		title: 'Ore dake Level Up na Ken Season 2: Arise from the Shadow',
		episode: 4,
	},
	{
		facts: page('https://example.cc/anime/spy-x-family-part-2', 'Spy x Family Part 2 Ep 5 | Stream'),
		title: 'Spy x Family Part 2',
		episode: 5,
	},
	{
		facts: page('https://example.cc/anime/bocchi', 'Bocchi the Rock! EP 12 - Watch free'),
		title: 'Bocchi the Rock!',
		episode: 12,
	},
	{
		facts: page('https://example.com/anime/sousou-no-frieren/episode-7', 'Player'),
		title: 'sousou no frieren',
		episode: 7,
	},
	{
		facts: page('https://example.cc/watch/kimetsu', 'Kimetsu no Yaiba: Hashira Geiko-hen - 第3話'),
		title: 'Kimetsu no Yaiba: Hashira Geiko-hen',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/dr-stone', 'Dr. Stone: Science Future Episode 3 - AnimeSite'),
		title: 'Dr. Stone: Science Future',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/mob-psycho', 'Mob Psycho 100 III Episode 5 English Sub'),
		title: 'Mob Psycho 100 III',
		episode: 5,
	},
	{
		facts: page('https://example.cc/watch/86', '86 EIGHTY-SIX Episode 3 | AnimeSite'),
		title: '86 EIGHTY-SIX',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/kaiju-no-8-season-2', 'Kaiju No. 8 Season 2 Episode 1 English Dub | AnimeSite'),
		title: 'Kaiju No. 8 Season 2',
		episode: 1,
	},
	{
		facts: page('https://example.cc/watch/oshi-no-ko-3', '【推しの子】 3rd Season Ep. 2 | Example'),
		title: '推しの子 3rd Season',
		episode: 2,
	},
	{
		facts: page('https://example.cc/watch/attack-on-titan/ep-3', 'Attack on Titan Episode 3'),
		title: 'Attack on Titan',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/x', 'AnimeSite | Sousou no Frieren Episode 4', { siteName: 'AnimeSite' }),
		title: 'Sousou no Frieren',
		episode: 4,
	},
	// titles that contain site wording or a spaced dash
	{
		facts: page('https://example.cc/watch/x', 'Sword Art Online Episode 3 | AnimeSite'),
		title: 'Sword Art Online',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/x', 'Free! - Episode 3 | AnimeSite'),
		title: 'Free!',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/x', 'Dandadan Episode 3 Free Online | AnimeSite'),
		title: 'Dandadan',
		episode: 3,
	},
	{
		facts: page('https://example.cc/watch/x', 'Kaguya-sama: Love Is War - Ultra Romantic Episode 5 | AnimeSite'),
		title: 'Kaguya-sama: Love Is War - Ultra Romantic',
		episode: 5,
	},
	{
		facts: page('https://example.cc/watch/x', 'Ep 3 - Wind Breaker'),
		title: 'Wind Breaker',
		episode: 3,
	},
	// URLs with a query or hash after the episode, a stray `%`, and a slug that ends in "online"
	{
		facts: page('https://example.cc/anime/sword-art-online/e-4?autoplay=1#player', 'Player'),
		title: 'sword art online',
		episode: 4,
	},
	{
		facts: page('https://example.cc/50%off/sousou-no-frieren/ep-2', 'Player'),
		title: 'sousou no frieren',
		episode: 2,
	},
	{
		facts: page('https://example.cc/watch/overlord-iv/ep-3', 'Overlord IV Episode 3 | AnimeSite', { seasonHint: 4 }),
		title: 'Overlord IV',
		episode: 3,
	},
];
