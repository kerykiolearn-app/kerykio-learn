import { SchoolItem, UserProfile } from '../types';

export interface EducationalFollowUpAnswers {
  pathPreference: 'academic' | 'technical' | 'vocational' | 'any';
  interestField: 'tech' | 'med' | 'human' | 'business' | 'arts' | 'any';
  priorityValue: 'prestige' | 'balance' | 'practice' | 'any';
}

export interface CompatibilityBreakdown {
  score: number;
  offeringMatch: number;
  pathMatch: number;
  fieldMatch: number;
  locationMatch: number;
  matchedOfferings: string[];
  reasons: string[];
}

export interface SchoolSearchCriteria {
  query?: string;
  city?: string;
  type?: string;
  field?: string;
  userInterests?: string[];
  educationLevel?: string;
  followUpAnswers?: Partial<EducationalFollowUpAnswers>;
}

// ========================================================
// OFICJALNA BAZA RZECZYWISTYCH POLSKICH INSTYTUCJI EDUKACYJNYCH
// (Zero atrap - faktyczne licea, technika, szkoły branżowe i uczelnie)
// ========================================================
export const POLISH_EDUCATIONAL_INSTITUTIONS: SchoolItem[] = [
  // --- BIAŁYSTOK & PODLASKIE ---
  {
    id: 'sch-uwb-bialystok',
    name: 'Uniwersytet w Białymstoku (UwB)',
    type: 'uczelnia',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Największa uczelnia publiczna w północno-wschodniej Polsce, oferująca prestiżowe kierunki ścisłe, humanistyczne, przyrodnicze i prawne na nowoczesnym kampusie.',
    profilesOrFields: ['Informatyka', 'Informatyka Stosowana', 'Prawo', 'Kryminologia', 'Ekonomia', 'Biologia z Biotechnologią', 'Fizyka Doświadczalna', 'Filologia angielska', 'Matematyka finansowa'],
    requirements: 'Matura: język polski, język obcy oraz przedmiot kierunkowy (np. matematyka / informatyka / biologia / historia na poziomie rozszerzonym).',
    strengths: [
      'Nowoczesny Kampus UwB z laboratoriami komputerowymi i fizycznymi',
      'Wysoka zdawalność na aplikacje prawnicze absolwentów Wydziału Prawa',
      'Kameralne grupy ćwiczeniowe i bezpośredni kontakt z kadrą naukową'
    ],
    challenges: [
      'Wysokie progi na kierunki Informatyka oraz Prawo',
      'Wymóg systematycznej pracy laboratoryjnej na kierunkach ścisłych'
    ],
    websiteUrl: 'https://uwb.edu.pl',
    address: 'ul. Świerkowa 20B, 15-328 Białystok'
  },
  {
    id: 'sch-pb-bialystok',
    name: 'Politechnika Białostocka (PB)',
    type: 'uczelnia',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Czołowa uczelnia techniczna Polski Wschodniej, laureat nagród za łaziki marsjańskie i innowacje inżynierskie.',
    profilesOrFields: ['Informatyka', 'Automatyka i Robotyka', 'Inżynieria Biomedyczna', 'Architektura', 'Budownictwo', 'Elektrotechnika', 'Mechatronika', 'Zarządzanie i Inżynieria Produkcji'],
    requirements: 'Matura: matematyka (rozszerzenie min. 50-70%), fizyka lub informatyka.',
    strengths: [
      'Światowej klasy koła naukowe robotyki i łazików marsjańskich',
      'Bardzo bliska współpraca z podlaskim klastrem IT i przemysłem',
      'Centrum Nowoczesnego Kształcenia i bogate zaplecze aparaturowe'
    ],
    challenges: [
      'Wymagający program z analizy matematycznej i algebry liniowej',
      'Duża liczba projektów semestralnych w laboratoriach'
    ],
    websiteUrl: 'https://pb.edu.pl',
    address: 'ul. Wiejska 45A, 15-351 Białystok'
  },
  {
    id: 'sch-umb-bialystok',
    name: 'Uniwersytet Medyczny w Białymstoku (UMB)',
    type: 'uczelnia',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Elitarna uczelnia medyczna o międzynarodowej renomie w badaniach nad genomiką, medycyną precyzyjną i sztuczną inteligencją w medycynie.',
    profilesOrFields: ['Kierunek Lekarski', 'Lekarsko-dentystyczny', 'Farmacja', 'Fizjoterapia', 'Analityka medyczna', 'Pielęgniarstwo', 'Dietetyka'],
    requirements: 'Matura rozszerzona: biologia oraz chemia (wymagane wyniki powyżej 80-85%).',
    strengths: [
      'Własne Centrum Badań Klinicznych i Centrum Bioinformatyki',
      'Bardzo wysokie wyniki absolwentów na Lekarskim Egzaminie Końcowym (LEK)',
      'Zabytkowy Pałac Branickich oraz nowoczesny Uniwersytecki Szpital Kliniczny'
    ],
    challenges: [
      'Ekstremalnie wysoki próg rekrutacyjny',
      'Intensywny tok nauki wymagający opanowania setek stron anatomii i biochemii'
    ],
    websiteUrl: 'https://umb.edu.pl',
    address: 'ul. Jana Kilińskiego 1, 15-089 Białystok'
  },
  {
    id: 'sch-1lo-bialystok',
    name: 'I Liceum Ogólnokształcące im. Adama Mickiewicza w Białymstoku',
    type: 'liceum',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Najwyżej oceniane liceum ogólnokształcące w województwie podlaskim (Złota Szkoła Perspektyw), kuźnia laureatów olimpiad.',
    profilesOrFields: ['Matematyczno-fizyczny z informatyką', 'Matematyczno-geograficzny', 'Biologiczno-chemiczny medyczny', 'Humanistyczno-prawny'],
    requirements: 'Punkty z egzaminu ósmoklasisty i świadectwa (zazwyczaj próg 165-185 pkt).',
    strengths: [
      'Wielokrotny lider rankingu Perspektywy w regionie',
      'Liczne sukcesy w Olimpiadzie Matematycznej, Fizycznej i Chemicznej',
      'Wysoka zdawalność matur rozszerzonych otwierająca drzwi na topowe uczelnie'
    ],
    challenges: [
      'Bardzo wysoki próg punktowy przy rekrutacji',
      'Duże tempo realizacji materiału i wysoka rywalizacja'
    ],
    websiteUrl: 'https://ilo.pl',
    address: 'ul. Brukowa 2, 15-889 Białystok'
  },
  {
    id: 'sch-2lo-bialystok',
    name: 'II Liceum Ogólnokształcące z BJN im. Bronisława Taraszkiewicza w Białymstoku',
    type: 'liceum',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Wybitna szkoła średnia słynąca z fenomenalnych klas biologiczno-chemicznych przygotowujących do studiów medycznych oraz klas matematycznych.',
    profilesOrFields: ['Biologiczno-chemiczny medyczny', 'Matematyczno-fizyczny politechniczny', 'Społeczno-prawny i lingwistyczny'],
    requirements: 'Wynik egzaminu ósmoklasisty (próg 160-178 pkt) oraz wysokie oceny z biologii, chemii lub matematyki.',
    strengths: [
      'Rekordowa liczba przyszłych studentów medycyny i stomatologii',
      'Wybitna kadra dydaktyczna i laboratoria chemiczno-biologiczne',
      'Świetna atmosfera sprzyjająca rozwojowi naukowemu'
    ],
    challenges: [
      'Bardzo duże obciążenie nauką pamięciową z biologii i chemii',
      'Wymóg nauki języka mniejszości (język białoruski)'
    ],
    websiteUrl: 'https://2lo.bialystok.pl',
    address: 'ul. Narewska 11, 15-849 Białystok'
  },
  {
    id: 'sch-zse-bialystok',
    name: 'Zespół Szkół Elektrycznych w Białymstoku (Technikum Elektryczne)',
    type: 'technikum',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Najlepsze technikum w regionie, wielokrotne Złote Technikum w rankingu Perspektyw. Gwarantuje profesjonalny zawód i świetną maturę.',
    profilesOrFields: ['Technik programista', 'Technik informatyk', 'Technik teleinformatyk', 'Technik elektronik', 'Technik elektryk', 'Technik automatyk'],
    requirements: 'Świadectwo szkoły podstawowej + wysokie punkty z matematyki i egzaminu ósmoklasisty (130-160 pkt).',
    strengths: [
      'Kwalifikacje zawodowe INF.03, INF.04 honorowane w całej Unii Europejskiej',
      'Zaawansowane pracownie sieci CISCO, mikrokontrolerów i programowania',
      'Równoległe wysokie wyniki matury rozszerzonej z matematyki i informatyki'
    ],
    challenges: [
      '5-letni cykl nauki łączący maturę z egzaminami zawodowymi',
      'Duża liczba godzin lekcyjnych tygodniowo (w tym praktyki warsztatowe)'
    ],
    websiteUrl: 'https://zse.bialystok.pl',
    address: 'al. 1000-lecia Państwa Polskiego 14, 15-111 Białystok'
  },
  {
    id: 'sch-zsgh-bialystok',
    name: 'Zespół Szkół Gastronomicznych w Białymstoku (Technikum i Szkoła Branżowa I stopnia)',
    type: 'branzowa',
    city: 'Białystok',
    region: 'podlaskie',
    description: 'Wiodąca szkoła zawodowa i technikum kształcące specjalistów gastronomii, dietetyki, cukiernictwa i hotelarstwa z praktykami zagranicznymi.',
    profilesOrFields: ['Kucharz (Szkoła Branżowa I stopnia)', 'Cukiernik (Szkoła Branżowa)', 'Technik żywienia i usług gastronomicznych', 'Technik hotelarstwa'],
    requirements: 'Świadectwo ukończenia szkoły podstawowej, badanie lekarskie do celów sanitarno-epidemiologicznych.',
    strengths: [
      'Natychmiastowe zatrudnienie na rynku pracy po ukończeniu nauki',
      'Profesjonalne kuchnie dydaktyczne i płatne staże branżowe',
      'Możliwość kontynuacji nauki w Branżowej Szkole II stopnia lub zdania matury'
    ],
    challenges: [
      'Wymóg sprawności manualnej i pracy zmianowej podczas praktyk',
      'Konieczność przestrzegania rygorystycznych procedur HACCP'
    ],
    websiteUrl: 'https://zsgh.bialystok.pl',
    address: 'ul. Knyszyńska 12, 15-003 Białystok'
  },

  // --- WARSZAWA & MAZOWIECKIE ---
  {
    id: 'sch-uw-warszawa',
    name: 'Uniwersytet Warszawski (UW)',
    type: 'uczelnia',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Największy uniwersytet w Polsce, lider ogólnopolskich rankingów akademickich oferujący wybitne studia na MIMUW i wydziałach społeczno-prawnych.',
    profilesOrFields: ['Informatyka (MIMUW)', 'Matematyka', 'Prawo', 'Psychologia', 'Kognitywistyka', 'Dziennikarstwo i Medioznawstwo', 'Zarządzanie', 'Stosunki Międzynarodowe'],
    requirements: 'Matura na poziomie rozszerzonym (progi na MIMUW i Prawo powyżej 88-95%).',
    strengths: [
      'MIMUW uważany za jeden z najlepszych wydziałów informatyki na świecie',
      'Ogromne możliwości wymiany międzynarodowej (Erasmus+, 4EU+ Alliance)',
      'Prestiż dyplomu i bezpośrednie oferty pracy od Google, Meta, Microsoft'
    ],
    challenges: [
      'Brak taryfy ulgowej na pierwszych semestrach matematyki i informatyki',
      'Duże rozproszenie wydziałów po całej Warszawie'
    ],
    websiteUrl: 'https://uw.edu.pl',
    address: 'ul. Krakowskie Przedmieście 26/28, 00-927 Warszawa'
  },
  {
    id: 'sch-pw-warszawa',
    name: 'Politechnika Warszawska (PW)',
    type: 'uczelnia',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Najbardziej prestiżowa uczelnia techniczna w Polsce, kuźnia kadr inżynierii, IT, cyberbezpieczeństwa i sztucznej inteligencji.',
    profilesOrFields: ['Informatyka (Wydział MiNI / WEiTI)', 'Cyberbezpieczeństwo', 'Automatyka i Robotyka', 'Inżynieria Danych', 'Lotnictwo i Kosmonautyka', 'Mechatronika', 'Architektura'],
    requirements: 'Matura rozszerzona: matematyka (kluczowa waga), fizyka/informatyka, język obcy.',
    strengths: [
      'Najwyższe średnie zarobki absolwentów według ogólnopolskiego systemu ELA',
      'Certyfikowane laboratoria badawcze i centra superkomputerowe',
      'Ponad 100 aktywnych kół inżynierskich budujących bolidy, samoloty i satelity'
    ],
    challenges: [
      'Bardzo wysokie wymagania zaliczeniowe z fizyki technicznej i elektroniki',
      'Ograniczona liczba miejsc w akademikach w centrum Warszawy'
    ],
    websiteUrl: 'https://pw.edu.pl',
    address: 'pl. Politechniki 1, 00-661 Warszawa'
  },
  {
    id: 'sch-sggw-warszawa',
    name: 'Szkoła Główna Gospodarstwa Wiejskiego w Warszawie (SGGW)',
    type: 'uczelnia',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Najstarsza i największa uczelnia przyrodniczo-rolnicza i weterynaryjna w Polsce z kompletnym, nowoczesnym miasteczkiem akademickim na Ursynowie.',
    profilesOrFields: ['Weterynaria (Medycyna weterynaryjna)', 'Biotechnologia', 'Zootechnika', 'Technologia Żywności', 'Dietetyka', 'Informatyka Stosowana', 'Architektura Krajobrazu'],
    requirements: 'Matura rozszerzona: biologia oraz chemia (na weterynarię próg zazwyczaj >75-80%).',
    strengths: [
      'Klinika Małych Zwierząt i Klinika Koni z najnowocześniejszym sprzętem diagnostycznym',
      'Zwarty, zielony kampus uniwersytecki ze szpitalami, halami sportowymi i basenem',
      'Europejska akredytacja EAEVE dla kierunku weterynaria'
    ],
    challenges: [
      'Duża liczba godzin zajęć klinicznych i dyżurów nocnych na weterynarii',
      'Wymóg praktyk hodowlanych i terenowych poza Warszawą'
    ],
    websiteUrl: 'https://sggw.edu.pl',
    address: 'ul. Nowoursynowska 166, 02-787 Warszawa'
  },
  {
    id: 'sch-sgh-warszawa',
    name: 'Szkoła Główna Handlowa w Warszawie (SGH)',
    type: 'uczelnia',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Najstarsza i najbardziej prestiżowa uczelnia ekonomiczno-biznesowa w Polsce, kształcąca liderów finansów, zarządzania i analityki danych.',
    profilesOrFields: ['Metody Ilościowe w Ekonomii i Systemy Informacyjne (MIESI)', 'Finanse i Rachunkowość', 'Zarządzanie', 'Ekonomia', 'Big Data i Analityka Biznesowa'],
    requirements: 'Matura rozszerzona z matematyki, języka obcego oraz przedmiotu dodatkowego (geografia / historia / fizyka / informatyka).',
    strengths: [
      'Unikalny elastyczny system wyboru wykładowców i przedmiotów od drugiego roku',
      'Lider zatrudnialności w bankowości inwestycyjnej, konsultingu (Big 4 / MBB)',
      'Prestiżowa akredytacja EQUIS i AMBA'
    ],
    challenges: [
      'Bardzo wysokie progi punktowe z matematyki rozszerzonej',
      'Duża presja środowiskowa na wczesne łączenie studiów z pracą w korporacjach'
    ],
    websiteUrl: 'https://sgh.waw.pl',
    address: 'al. Niepodległości 162, 02-554 Warszawa'
  },
  {
    id: 'sch-14lo-staszic-warszawa',
    name: 'XIV Liceum Ogólnokształcące im. Stanisława Staszica w Warszawie',
    type: 'liceum',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Legendarne liceum, wielokrotny zdobywca 1. miejsca w ogólnopolskim rankingu Perspektyw, szkoła mistrzów matematyki i informatyki.',
    profilesOrFields: ['Matematyczno-fizyczny olimpijski', 'Matematyczno-informatyczny', 'Matematyczno-chemiczny z biologią'],
    requirements: 'Wynik egzaminu ósmoklasisty powyżej 185-195 pkt lub tytuł laureata ogólnopolskiej olimpiady przedmiotowej.',
    strengths: [
      'Niezrównany poziom nauczania matematyki, fizyki i informatyki w skali kraju',
      'Dziesiątki laureatów i finalistów olimpiad międzynarodowych co roku',
      'Ścisła współpraca dydaktyczna z Politechniką Warszawską i Uniwersytetem Warszawskim'
    ],
    challenges: [
      'Jeden z najwyższych progów rekrutacyjnych w całej Polsce',
      'Bardzo wymagający program wykraczający daleko poza podstawę programową liceum'
    ],
    websiteUrl: 'https://staszic.waw.pl',
    address: 'ul. Nowowiejska 37A, 02-010 Warszawa'
  },
  {
    id: 'sch-technikum-mechatroniczne-warszawa',
    name: 'Technikum Mechatroniczne nr 1 w Warszawie (ZSLiT nr 1)',
    type: 'technikum',
    city: 'Warszawa',
    region: 'mazowieckie',
    description: 'Wielokrotny zwycięzca rankingu techników w Polsce, wzorcowa szkoła zawodowa o profilu robotyki, IT i mechatroniki.',
    profilesOrFields: ['Technik mechatronik', 'Technik programista', 'Technik informatyk', 'Technik robotyk'],
    requirements: 'Egzamin ósmoklasisty (próg zazwyczaj >160 pkt), predyspozycje techniczne i logiczne.',
    strengths: [
      'Nowoczesny park maszynowy CNC, ramiona robotów przemysłowych KUKA, laboratoria PLC',
      'Praktyki w wiodących koncernach inżynieryjnych i technologicznych',
      'Wyniki matur z matematyki porównywalne z najlepszymi liceami ogólnokształcącymi'
    ],
    challenges: [
      'Wysoki próg punktowy – rekrutują się tu najlepsi absolwenci podstawówek w Warszawie',
      'Intensywne przygotowanie do egzaminów kwalifikacyjnych w technikach'
    ],
    websiteUrl: 'https://mti.edu.pl',
    address: 'ul. Wiśniowa 56, 02-520 Warszawa'
  },

  // --- KRAKÓW & MAŁOPOLSKA ---
  {
    id: 'sch-uj-krakow',
    name: 'Uniwersytet Jagielloński w Krakowie (UJ)',
    type: 'uczelnia',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Najstarsza polska uczelnia (zał. 1364 r.), jeden z najważniejszych ośrodków badawczych w Europie Środkowej z Collegium Medicum i Kampusem 600-lecia.',
    profilesOrFields: ['Prawo', 'Medycyna (Collegium Medicum)', 'Informatyka Analityczna', 'Biotechnologia', 'Psychologia', 'Kognitywistyka', 'Filologia angielska', 'Biochemia'],
    requirements: 'Świetne wyniki maturalne z przedmiotów rozszerzonych (często >85-90%).',
    strengths: [
      'Ogromny prestiż historyczny połączony z najnowocześniejszym Kampusem III UJ',
      'Wydział Matematyki i Informatyki z unikalnym kierunkiem Informatyka Analityczna (TCS)',
      'Collegium Medicum z własnymi szpitalami uniwersyteckimi w Krakowie-Prokocimiu'
    ],
    challenges: [
      'Bardzo wysokie progi na medycynę, psychologię i prawo',
      'Duże wymagania dotyczące samodzielnej kwerendy naukowej i bibliotecznej'
    ],
    websiteUrl: 'https://uj.edu.pl',
    address: 'ul. Gołębia 24, 31-007 Kraków'
  },
  {
    id: 'sch-agh-krakow',
    name: 'Akademia Górniczo-Hutnicza w Krakowie (AGH)',
    type: 'uczelnia',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Ścisła czołówka polskich uczelni technicznych, europejski lider w dziedzinie technologii kosmicznych, IT, robotyki i energetyki odnawialnej.',
    profilesOrFields: ['Informatyka i Systemy Inteligentne', 'Cyberbezpieczeństwo', 'Automatyka i Robotyka', 'Inżynieria Akustyczna', 'Informatyka Społeczna', 'Odnawialne Źródła Energii'],
    requirements: 'Matura rozszerzona: matematyka (główny wskaźnik) oraz fizyka, chemia lub informatyka.',
    strengths: [
      'Superkomputer Prometheum i Helios w Cyfronecie AGH do dyspozycji studentów',
      'Największe, tętniące życiem Miasteczko Studenckie w Polsce (wszystko w jednym miejscu)',
      'Ogromne zapotrzebowanie pracodawców z krakowskiego Silicon Valley na absolwentów AGH'
    ],
    challenges: [
      'Wysoki poziom trudności egzaminów z fizyki i analizy matematycznej',
      'Rygorystyczne terminy oddawania projektów laboratoryjnych'
    ],
    websiteUrl: 'https://agh.edu.pl',
    address: 'al. Adama Mickiewicza 30, 30-059 Kraków'
  },
  {
    id: 'sch-5lo-witkowski-krakow',
    name: 'V Liceum Ogólnokształcące im. Augusta Witkowskiego w Krakowie',
    type: 'liceum',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Najsłynniejsze krakowskie liceum ogólnokształcące, wieloletni lider w Małopolsce, wybitne klasy algorytmiczne i medyczne.',
    profilesOrFields: ['Matematyczno-fizyczny algorytmiczny', 'Biologiczno-chemiczny medyczny', 'Humanistyczno-historyczny'],
    requirements: 'Punkty z egzaminu ósmoklasisty (zazwyczaj próg 175-188 pkt).',
    strengths: [
      'Czołówka ogólnopolskich olimpiad informatycznych, matematycznych i biologicznych',
      'Wykłady uniwersyteckie prowadzone bezpośrednio w murach szkoły przez profesorów UJ i AGH',
      'Niepowtarzalna tradycja i wysoka kultura akademicka'
    ],
    challenges: [
      'Bardzo wysokie tempo pracy i wysokie wymagania nauczycieli',
      'Stresogenna atmosfera dużej rywalizacji wśród uczniów'
    ],
    websiteUrl: 'https://v-lo.krakow.pl',
    address: 'ul. Studencka 12, 31-116 Kraków'
  },
  {
    id: 'sch-technikum-lacznosci-krakow',
    name: 'Technikum Łączności nr 1 w Krakowie (ZSŁ)',
    type: 'technikum',
    city: 'Kraków',
    region: 'małopolskie',
    description: 'Najlepsze technikum w Małopolsce, od lat w pierwszej trójce rankingu Perspektyw. Specjalizacja: programowanie, teleinformatyka i elektronika.',
    profilesOrFields: ['Technik programista', 'Technik informatyk', 'Technik teleinformatyk', 'Technik elektronik'],
    requirements: 'Egzamin ósmoklasisty z matematyki i języka polskiego (próg 145-165 pkt).',
    strengths: [
      'Rewelacyjna zdawalność egzaminów zawodowych (blisko 100%)',
      'Specjalistyczne pracownie sieci światłowodowych i systemów wbudowanych',
      'Absolwenci natychmiast znajdują zatrudnienie lub kontynuują studia na AGH i PK'
    ],
    challenges: [
      'Wymaga łączenia nauki zawodowej z przygotowaniem do matury rozszerzonej',
      'Wysoka liczba godzin lekcyjnych dziennie'
    ],
    websiteUrl: 'https://tl.krakow.pl',
    address: 'ul. Monte Cassino 31, 30-324 Kraków'
  },

  // --- WROCŁAW & DOLNY ŚLĄSK ---
  {
    id: 'sch-pwr-wroclaw',
    name: 'Politechnika Wrocławska (PWr)',
    type: 'uczelnia',
    city: 'Wrocław',
    region: 'dolnośląskie',
    description: 'Czołowa uczelnia techniczna Dolnego Śląska, słynąca ze sztucznej inteligencji, inżynierii kwantowej i współpracy z przemysłem motoryzacyjnym i IT.',
    profilesOrFields: ['Informatyka Algorytmiczna', 'Sztuczna Inteligencja', 'Automatyka i Robotyka', 'Cyberbezpieczeństwo', 'Architektura', 'Inżynieria Biomedyczna', 'Mechanika i Budowa Maszyn'],
    requirements: 'Matura rozszerzona: matematyka oraz fizyka, chemia lub informatyka.',
    strengths: [
      'Jeden z najlepszych w Polsce kierunków Sztuczna Inteligencja',
      'Przepiękny kampus nad Odrą ze słynną kolejką linową Polinka',
      'Bezpośrednie kontakty rekrutacyjne z Nokią, Google, Volvo, 3M'
    ],
    challenges: [
      'Wysoka selekcja na pierwszym roku na wydziałach informatycznych',
      'Skomplikowany system zapisów na kursy (ogólnouczelniany system zapisów)'
    ],
    websiteUrl: 'https://pwr.edu.pl',
    address: 'Wybrzeże Stanisława Wyspiańskiego 27, 50-370 Wrocław'
  },
  {
    id: 'sch-uwr-wroclaw',
    name: 'Uniwersytet Wrocławski (UWr)',
    type: 'uczelnia',
    city: 'Wrocław',
    region: 'dolnośląskie',
    description: 'Prestiżowy uniwersytet badawczy (IDUB), którego Instytut Informatyki wykształcił wielu mistrzów świata w programowaniu zespołowym ACM-ICPC.',
    profilesOrFields: ['Informatyka', 'Indywidualne Studia Informatyczno-Matematyczne (ISIM)', 'Prawo', 'Psychologia', 'Biotechnologia', 'Dziennikarstwo'],
    requirements: 'Matura rozszerzona z przedmiotów kierunkowych.',
    strengths: [
      'Światowy poziom nauczania algorytmiki i struktur danych w Instytucie Informatyki',
      'Uczelnia Badawcza z wysokimi stypendiami dla uzdolnionych studentów',
      'Wspaniała tradycja i bogate życie kulturalne we Wrocławiu'
    ],
    challenges: [
      'Wymagający próg wejścia na kierunek ISIM i Informatyka',
      'Rozproszenie budynków dydaktycznych po całym mieście'
    ],
    websiteUrl: 'https://uwr.edu.pl',
    address: 'pl. Uniwersytecki 1, 50-137 Wrocław'
  },
  {
    id: 'sch-14lo-wroclaw',
    name: 'XIV Liceum Ogólnokształcące im. Polonii Belgijskiej we Wrocławiu',
    type: 'liceum',
    city: 'Wrocław',
    region: 'dolnośląskie',
    description: 'Wieloletni triumfator ogólnopolskich rankingów szkół średnich, potęga w olimpiadach chemicznych, matematycznych i informatycznych.',
    profilesOrFields: ['Matematyczno-fizyczny uniwersytecki', 'Biologiczno-chemiczny medyczny', 'Matematyczno-informatyczny'],
    requirements: 'Punkty z egzaminu ósmoklasisty (zazwyczaj próg 175-190 pkt).',
    strengths: [
      'Stała obecność na podium ogólnopolskiego rankingu Perspektywy',
      'Możliwość realizacji indywidualnego toku nauki z tutorami akademickimi',
      'Nadzwyczajne wyniki egzaminów maturalnych otwierające wstęp na Oxford i Cambridge'
    ],
    challenges: [
      'Wymóg bardzo dużej dojrzałości naukowej i samodyscypliny',
      'Bardzo wysoki poziom wymagań bieżących'
    ],
    websiteUrl: 'https://lo14.wroc.pl',
    address: 'ul. Toruńska 86, 51-164 Wrocław'
  },
  {
    id: 'sch-technikum-10-ezn-wroclaw',
    name: 'Technikum nr 10 we Wrocławiu (Elektroniczne Zakłady Naukowe)',
    type: 'technikum',
    city: 'Wrocław',
    region: 'dolnośląskie',
    description: 'Elitarne technikum elektroniczno-informatyczne z tradycjami, czołowa placówka kształcenia inżynierskiego we Wrocławiu.',
    profilesOrFields: ['Technik informatyk', 'Technik programista', 'Technik mechatronik', 'Technik automatyk'],
    requirements: 'Egzamin ósmoklasisty (punkty z matematyki i fizyki, próg 140-165 pkt).',
    strengths: [
      'Wyjątkowo wysoki poziom nauczania elektroniki i programowania mikrokontrolerów',
      'Nowoczesne laboratoria sieciowe i pracownie robotyki',
      'Świetne przygotowanie do studiów na Politechnice Wrocławskiej'
    ],
    challenges: [
      'Duża liczba sprawdzianów i kolokwiów laboratoryjnych',
      'Wymóg precyzji w zajęciach warsztatowo-lutowniczych'
    ],
    websiteUrl: 'https://ezn.edu.pl',
    address: 'ul. Braniborska 57, 53-680 Wrocław'
  },

  // --- POZNAŃ & WIELKOPOLSKA ---
  {
    id: 'sch-uam-poznan',
    name: 'Uniwersytet im. Adama Mickiewicza w Poznaniu (UAM)',
    type: 'uczelnia',
    city: 'Poznań',
    region: 'wielkopolskie',
    description: 'Jedna z największych Uczelni Badawczych w Polsce z nowoczesnym kampusem na Morasku i wybitnymi wydziałami nauk ścisłych i humanistycznych.',
    profilesOrFields: ['Informatyka', 'Bioinformatyka', 'Prawo', 'Psychologia', 'Filologia angielska', 'Geoinformacja', 'Kognitywistyka'],
    requirements: 'Matura na poziomie rozszerzonym z przedmiotów kierunkowych.',
    strengths: [
      'Kampus Morasko: skupienie wydziałów ścisłych, nowoczesna infrastruktura i biblioteki',
      'Status Uczelni Badawczej (IDUB) gwarantujący granty dla młodych naukowców',
      'Wysoka jakość kształcenia na Wydziale Matematyki i Informatyki'
    ],
    challenges: [
      'Dojazd na Kampus Morasko z odleglejszych części Poznania',
      'Duża liczba studentów na kierunkach prawniczych i psychologicznych'
    ],
    websiteUrl: 'https://amu.edu.pl',
    address: 'ul. Henryka Wieniawskiego 1, 61-712 Poznań'
  },
  {
    id: 'sch-put-poznan',
    name: 'Politechnika Poznańska (PP)',
    type: 'uczelnia',
    city: 'Poznań',
    region: 'wielkopolskie',
    description: 'Wiodąca uczelnia techniczna, polski lider w dziedzinie sztucznej inteligencji, automatyki i inżynierii transportu.',
    profilesOrFields: ['Sztuczna Inteligencja', 'Informatyka', 'Automatyka i Robotyka', 'Lotnictwo i Kosmonautyka', 'Mechatronika', 'Logistyka'],
    requirements: 'Matura rozszerzona: matematyka + fizyka lub informatyka.',
    strengths: [
      'Kampus Piotrowo malowniczo położony nad Wartą z nowoczesnym Centrum Mechatroniki',
      'Europejski Uniwersytet EUNICE otwierający międzynarodową ścieżkę kształcenia',
      'Wysokie zapotrzebowanie pracodawców z Wielkopolski na inżynierów PP'
    ],
    challenges: [
      'Wysoki próg na kierunek Sztuczna Inteligencja (studia w j. angielskim i polskim)',
      'Intensywne laboratoria inżynierskie'
    ],
    websiteUrl: 'https://put.poznan.pl',
    address: 'pl. Marii Skłodowskiej-Curie 5, 60-965 Poznań'
  },
  {
    id: 'sch-technikum-komunikacji-poznan',
    name: 'Technikum Komunikacji w Poznaniu (ZSK)',
    type: 'technikum',
    city: 'Poznań',
    region: 'wielkopolskie',
    description: 'Wielokrotnie uznawane za najlepsze technikum w Polsce w rankingu Perspektyw. Wybitne wyniki matur i egzaminów zawodowych.',
    profilesOrFields: ['Technik informatyk', 'Technik programista', 'Technik automatyk', 'Technik robotyk', 'Technik elektroenergetyk'],
    requirements: 'Świetny wynik egzaminu ósmoklasisty z matematyki (próg zazwyczaj >150-165 pkt).',
    strengths: [
      'Złote Technikum nr 1 w Wielkopolsce od wielu lat',
      'Egzaminy maturalne z matematyki zdawane na poziomie najlepszych liceów',
      'Znakomite pracownie IT i automatyki przemysłowej'
    ],
    challenges: [
      'Duża konkurencja o miejsca przy naborze',
      'Intensywny tok nauki łączący wiedzę akademicką z inżynierską praktyką'
    ],
    websiteUrl: 'https://zsk.poznan.pl',
    address: 'ul. Fredry 13, 61-701 Poznań'
  },

  // --- GDAŃSK & POMORSKIE ---
  {
    id: 'sch-pg-gdansk',
    name: 'Politechnika Gdańska (PG)',
    type: 'uczelnia',
    city: 'Gdańsk',
    region: 'pomorskie',
    description: 'Jedna z najstarszych uczelni technicznych w Polsce, uczelnia badawcza o wyjątkowej architekturze i czołowych programach z informatyki i inżynierii danych.',
    profilesOrFields: ['Informatyka', 'Automatyka, Cybernetyka i Robotyka', 'Inżynieria Danych', 'Architektura', 'Okrętownictwo i Technologie Oceaniczne', 'Inżynieria Biomedyczna'],
    requirements: 'Matura rozszerzona: matematyka (kluczowa), fizyka lub informatyka.',
    strengths: [
      'Wydział Elektroniki, Telekomunikacji i Informatyki (WETI) to potęga badawcza',
      'Historyczny, a zarazem zmodernizowany kampus w sercu Gdańska-Wrzeszcza',
      'Świetne zarobki absolwentów w trójmiejskim sektorze IT i inżynierii morskiej'
    ],
    challenges: [
      'Wysokie progi na WETI i Architekturę',
      'Duża ilość ćwiczeń projektowych i sprawozdań z laboratoriów'
    ],
    websiteUrl: 'https://pg.edu.pl',
    address: 'ul. Gabriela Narutowicza 11/12, 80-233 Gdańsk'
  },
  {
    id: 'sch-ug-gdansk',
    name: 'Uniwersytet Gdański (UG)',
    type: 'uczelnia',
    city: 'Gdańsk',
    region: 'pomorskie',
    description: 'Wiodąca uczelnia uniwersytecka Pomorza ze spektakularnym Kampusem Oliwa i Międzyuczelnianym Wydziałem Biotechnologii.',
    profilesOrFields: ['Biotechnologia (MWB UG i GUMed)', 'Informatyka', 'Prawo', 'Psychologia', 'Oceanografia', 'Kryminologia', 'Finanse i Rachunkowość'],
    requirements: 'Matura z przedmiotów rozszerzonych zależnie od wydziału.',
    strengths: [
      'Międzyuczelniany Wydział Biotechnologii UG-GUMed ma prestiż międzynarodowy',
      'Unikalne kierunki morskie (Oceanografia, Gospodarka Przestrzenna)',
      'Nowoczesny Kampus Oliwa z biblioteką główną i salami multimedialnymi'
    ],
    challenges: [
      'Wysokie progi rekrutacyjne na Biotechnologię, Psychologię i Prawo',
      'Duże grupy wykładowe na kierunkach humanistyczno-społecznych'
    ],
    websiteUrl: 'https://ug.edu.pl',
    address: 'ul. Jana Bażyńskiego 8, 80-309 Gdańsk'
  },
  {
    id: 'sch-3lo-gdynia',
    name: 'III Liceum Ogólnokształcące z Oddziałami Dwujęzycznymi im. Marynarki Wojennej RP w Gdyni',
    type: 'liceum',
    city: 'Gdynia',
    region: 'pomorskie',
    description: 'Elitarne liceum ogólnokształcące na Pomorzu (Trójka Gdynia), program Matury Międzynarodowej (IB) i kuźnia talentów olimpijskich.',
    profilesOrFields: ['Matematyczno-fizyczno-informatyczny', 'Matura Międzynarodowa IB', 'Biologiczno-chemiczny z językiem angielskim'],
    requirements: 'Egzamin ósmoklasisty (progi >175-188 pkt) + sprawdzian predyspozycji językowych na oddziały dwujęzyczne/IB.',
    strengths: [
      'Program International Baccalaureate (IB) otwierający wstęp na uczelnie zagraniczne',
      'Niezliczone medale na olimpiadach międzynarodowych z informatyki i fizyki',
      'Wysoki poziom dwujęzyczności i nauczania w języku angielskim'
    ],
    challenges: [
      'Ekstremalnie trudny proces rekrutacyjny',
      'Wysokie obciążenie nauką w systemie dwujęzycznym/IB'
    ],
    websiteUrl: 'https://lo3.gdynia.pl',
    address: 'ul. Legionów 27, 81-405 Gdynia'
  },
  {
    id: 'sch-technikum-lacznosci-gdansk',
    name: 'Technikum Łączności im. Obrońców Poczty Polskiej w Gdańsku (ZSŁ)',
    type: 'technikum',
    city: 'Gdańsk',
    region: 'pomorskie',
    description: 'Najwyżej notowane technikum w Trójmieście, szkoła z tradycjami kształcąca programistów, teleinformatyków i automatyków.',
    profilesOrFields: ['Technik programista', 'Technik informatyk', 'Technik teleinformatyk', 'Technik automatyk'],
    requirements: 'Świadectwo ukończenia szkoły podstawowej, punkty z egzaminu ósmoklasisty (135-160 pkt).',
    strengths: [
      'Wielokrotny Złoty Medalista rankingu Perspektywy w województwie pomorskim',
      'Nowoczesne laboratoria sieciowe, światłowodowe i automatyki',
      'Wysokie wskaźniki zatrudnienia zaraz po obronie dyplomu technika'
    ],
    challenges: [
      'Wysoki rygor przygotowania do egzaminów zawodowych',
      'Duża liczba godzin nauki'
    ],
    websiteUrl: 'https://zsl.gda.pl',
    address: 'ul. Podwale Staromiejskie 51/52, 80-845 Gdańsk'
  },

  // --- ŁÓDŹ, KATOWICE, LUBLIN, TORUŃ ---
  {
    id: 'sch-politechnika-lodzka',
    name: 'Politechnika Łódzka (PŁ)',
    type: 'uczelnia',
    city: 'Łódź',
    region: 'łódzkie',
    description: 'Trzecia uczelnia techniczna w Polsce pod względem patentów, słynąca z informatyki stosowanej, inżynierii biomedycznej i chemicznej.',
    profilesOrFields: ['Informatyka Stosowana', 'Automatyka i Robotyka', 'Biotechnologia', 'Inżynieria Biomedyczna', 'Architektura', 'Zarządzanie'],
    requirements: 'Matura rozszerzona: matematyka oraz fizyka lub chemia.',
    strengths: [
      'Centrum Kształcenia Międzynarodowego (IFE) z wykładami po angielsku i francusku',
      'Piękny, zrewitalizowany kampus z zabytkowymi pofabrykanckimi willami i parkami',
      'Duża liczba patentów i grantów wdrożeniowych'
    ],
    challenges: [
      'Wymóg znajomości języków obcych na kierunkach z programem IFE',
      'Trudne laboratoria z chemii i fizyki stosowanej'
    ],
    websiteUrl: 'https://p.lodz.pl',
    address: 'ul. Żeromskiego 116, 90-924 Łódź'
  },
  {
    id: 'sch-politechnika-slaska',
    name: 'Politechnika Śląska w Gliwicach/Katowicach',
    type: 'uczelnia',
    city: 'Gliwice',
    region: 'śląskie',
    description: 'Jedyna na Śląsku Uczelnia Badawcza (IDUB), przemysłowe serce inżynierii, automatyki, informatyki i inżynierii materiałowej.',
    profilesOrFields: ['Informatyka', 'Automatyka i Robotyka', 'Mechatronika', 'Cyberbezpieczeństwo', 'Inżynieria Lotnicza', 'Transport'],
    requirements: 'Matura rozszerzona z matematyki oraz przedmiotów ścisłych.',
    strengths: [
      'Status Uczelni Badawczej i gigantyczne zaplecze przemysłowe Śląska i Zagłębia',
      'Ścisła integracja z Katowicką Specjalną Strefą Ekonomiczną',
      'Bardzo wysoka zdawalność egzaminów inżynierskich'
    ],
    challenges: [
      'Rozproszenie wydziałów pomiędzy Gliwicami, Katowicami i Zabrzem',
      'Wymagający program z elektrotechniki i teorii sterowania'
    ],
    websiteUrl: 'https://polsl.pl',
    address: 'ul. Akademicka 2A, 44-100 Gliwice'
  },
  {
    id: 'sch-umcs-lublin',
    name: 'Uniwersytet Marii Curie-Skłodowskiej w Lublinie (UMCS)',
    type: 'uczelnia',
    city: 'Lublin',
    region: 'lubelskie',
    description: 'Największa uczelnia uniwersytecka we wschodniej Polsce z urokliwym miasteczkiem akademickim w centrum Lublina.',
    profilesOrFields: ['Informatyka', 'Prawo', 'Psychologia', 'Biotechnologia', 'Kognitywistyka', 'Produkcja Medialna'],
    requirements: 'Wyniki maturalne z wiodących przedmiotów.',
    strengths: [
      'Zwarte miasteczko akademickie w centrum Lublina z bogatym życiem studenckim',
      'Przystępne koszty życia i wysoka dostępność akademików',
      'Wysoki poziom badań z biochemii i fizyki jądrowej'
    ],
    challenges: [
      'Ograniczona liczba miejsc w laboratoriach bioinformatycznych',
      'Zróżnicowany poziom rekrutacyjny na poszczególnych wydziałach'
    ],
    websiteUrl: 'https://umcs.pl',
    address: 'pl. Marii Curie-Skłodowskiej 5, 20-031 Lublin'
  },
  {
    id: 'sch-umk-torun',
    name: 'Uniwersytet Mikołaja Kopernika w Toruniu (UMK)',
    type: 'uczelnia',
    city: 'Toruń',
    region: 'kujawsko-pomorskie',
    description: 'Prestiżowa Uczelnia Badawcza (IDUB) słynąca z astronomii, fizyki, informatyki, konserwacji zabytków oraz Collegium Medicum w Bydgoszczy.',
    profilesOrFields: ['Astronomia', 'Informatyka Stosowana', 'Medycyna (Collegium Medicum)', 'Prawo', 'Konserwacja Dzieł Sztuki', 'Psychologia'],
    requirements: 'Matura na poziomie rozszerzonym z przedmiotów kierunkowych.',
    strengths: [
      'Światowe Centrum Astronomii w Piwnicach z radioteleskopem RT4',
      'Status Uczelni Badawczej (IDUB)',
      'Wyjątkowy klimat toruńskiej starówki i nowoczesnego kampusu Bielany'
    ],
    challenges: [
      'Dojazdy studentów medycyny między Toruniem a Bydgoszczą',
      'Wysoki próg na medycynę i prawo'
    ],
    websiteUrl: 'https://umk.pl',
    address: 'ul. Gagarina 11, 87-100 Toruń'
  }
];

// ========================================================
// SŁOWNIK TEMATYCZNY OFERT EDUKACYJNYCH (WYSZUKIWANIE PO OFERCIE)
// ========================================================
const OFFERINGS_THESAURUS: Record<string, string[]> = {
  programowanie: ['programista', 'informatyk', 'informatyka', 'cyberbezpieczeństwo', 'sztuczna inteligencja', 'algorytmy', 'python', 'java', 'web', 'mechatronika', 'systemy inteligentne'],
  informatyka: ['informatyka', 'programista', 'cyberbezpieczeństwo', 'sztuczna inteligencja', 'dane', 'sieci', 'teleinformatyk', 'bazy danych'],
  weterynaria: ['weterynaria', 'zootechnika', 'zwierzęta', 'biotechnologia', 'przyrodniczy', 'biologia'],
  grafika: ['grafika', 'architektura', 'nowe media', 'multimedia', 'wzornictwo', 'sztuka', 'design', 'animacja', 'projektowanie'],
  medycyna: ['lekarski', 'lekarsko-dentystyczny', 'stomatologia', 'farmacja', 'fizjoterapia', 'analityka medyczna', 'pielęgniarstwo', 'biologiczno-chemiczny', 'medyczny', 'zdrowie'],
  prawo: ['prawo', 'kryminologia', 'społeczno-prawny', 'humanistyczno-prawny', 'administracja', 'adwokat', 'radca'],
  psychologia: ['psychologia', 'kognitywistyka', 'pedagogika', 'społeczny', 'diagnoza'],
  architektura: ['architektura', 'budownictwo', 'inżynieria lądowa', 'architektura krajobrazu', 'urbanistyka'],
  biznes: ['ekonomia', 'finanse', 'zarządzanie', 'rachunkowość', 'marketing', 'biznes', 'przedsiębiorczość', 'big data'],
  automatyka: ['automatyka', 'robotyka', 'mechatronika', 'elektronika', 'elektrotechnika', 'sterowanie', 'plc'],
  języki: ['filologia', 'lingwistyka', 'języki obce', 'angielski', 'dwujęzyczny', 'tłumaczenia'],
  gastronomia: ['kucharz', 'cukiernik', 'żywienie', 'gastronomia', 'hotelarstwo', 'usługi gastronomiczne'],
  mechanika: ['mechanik', 'pojazdy', 'motoryzacja', 'obrabiarki', 'cnc', 'budowa maszyn']
};

export class EducationDiscoveryService {
  /**
   * Wyszukuje placówki edukacyjne z uwzględnieniem wyszukiwania po OFERTACH (profilesOrFields, opisy, słowa kluczowe)
   * oraz kalkuluje matematyczne dopasowanie dla każdego rekordu.
   */
  public searchSchools(criteria: SchoolSearchCriteria): SchoolItem[] {
    const {
      query = '',
      city = '',
      type = 'all',
      field = '',
      userInterests = [],
      educationLevel = 'auto',
      followUpAnswers = {}
    } = criteria;

    let items = [...POLISH_EDUCATIONAL_INSTITUTIONS];

    // 1. Filtr typu placówki
    if (type && type !== 'all') {
      items = items.filter((s) => s.type === type);
    }

    // 2. Filtr miasta / regionu
    if (city && city.trim()) {
      const c = city.trim().toLowerCase();
      items = items.filter(
        (s) =>
          s.city.toLowerCase().includes(c) ||
          s.region.toLowerCase().includes(c) ||
          c.includes(s.city.toLowerCase())
      );
    }

    // 3. Wyszukiwanie po OFERTACH EDUKACYJNYCH (field + query)
    const combinedSearchTerms: string[] = [];
    if (field && field.trim()) combinedSearchTerms.push(field.trim().toLowerCase());
    if (query && query.trim()) combinedSearchTerms.push(query.trim().toLowerCase());

    if (combinedSearchTerms.length > 0) {
      items = items.filter((school) => {
        return combinedSearchTerms.some((term) => {
          // A. Sprawdzenie bezpośrednie w polach szkoły
          const inName = school.name.toLowerCase().includes(term);
          const inDesc = school.description.toLowerCase().includes(term);
          const inProfiles = school.profilesOrFields.some((p) => p.toLowerCase().includes(term));
          if (inName || inDesc || inProfiles) return true;

          // B. Sprawdzenie w słowniku synonimów ofert (np. 'programowanie' -> 'technik programista', 'informatyka')
          for (const [key, synonyms] of Object.entries(OFFERINGS_THESAURUS)) {
            if (term.includes(key) || key.includes(term)) {
              const matchedSynonym = synonyms.some((syn) =>
                school.profilesOrFields.some((p) => p.toLowerCase().includes(syn)) ||
                school.description.toLowerCase().includes(syn)
              );
              if (matchedSynonym) return true;
            }
          }

          return false;
        });
      });
    }

    // 4. Kalkulacja matematycznej kompatybilności (Formula Weighted Scoring)
    const scoredItems = items.map((school) => {
      const breakdown = this.calculateCompatibility(school, {
        queryTerms: combinedSearchTerms,
        userInterests,
        educationLevel,
        targetCity: city,
        followUpAnswers
      });

      return {
        ...school,
        fitScore: breakdown.score
      };
    });

    // 5. Sortowanie od najwyższego wyniku dopasowania
    scoredItems.sort((a, b) => (b.fitScore || 0) - (a.fitScore || 0));

    return scoredItems;
  }

  /**
   * MATEMATYCZNY SILNIK DOPASOWANIA (Weighted Compatibility Formula):
   * Fit = round( w_offering * S_offering + w_path * S_path + w_field * S_field + w_location * S_loc )
   */
  public calculateCompatibility(
    school: SchoolItem,
    context: {
      queryTerms: string[];
      userInterests: string[];
      educationLevel?: string;
      targetCity?: string;
      followUpAnswers?: Partial<EducationalFollowUpAnswers>;
    }
  ): CompatibilityBreakdown {
    const { queryTerms, userInterests, educationLevel, targetCity, followUpAnswers } = context;

    // Wagi składowe (Suma = 100%)
    const W_OFFERING = 0.40;  // 40% Dopasowanie oferty edukacyjnej (szukane kierunki/profile)
    const W_PATH = 0.25;      // 25% Dopasowanie typu ścieżki (LO vs Technikum vs Uczelnia vs Branżowa)
    const W_FIELD = 0.20;     // 20% Zgodność z profilem zainteresowań użytkownika
    const W_LOCATION = 0.15;  // 15% Zgodność lokalizacji (miasto / region)

    // --- 1. S_offering: Dopasowanie wyszukiwanej oferty edukacyjnej (0 - 100) ---
    let offeringScore = 65; // Bazowy poziom zainteresowania ofertą
    const matchedOfferings: string[] = [];

    const allKeywords = [...queryTerms, ...userInterests.map((i) => i.toLowerCase())];

    if (allKeywords.length > 0) {
      let hits = 0;
      allKeywords.forEach((kw) => {
        school.profilesOrFields.forEach((prof) => {
          const pLower = prof.toLowerCase();
          if (pLower.includes(kw) || kw.includes(pLower)) {
            hits++;
            if (!matchedOfferings.includes(prof)) matchedOfferings.push(prof);
          } else {
            // Sprawdzenie w tezaurusie
            for (const [key, synonyms] of Object.entries(OFFERINGS_THESAURUS)) {
              if (kw.includes(key) && synonyms.some((syn) => pLower.includes(syn))) {
                hits++;
                if (!matchedOfferings.includes(prof)) matchedOfferings.push(prof);
              }
            }
          }
        });
      });

      if (hits > 0) {
        offeringScore = Math.min(100, 70 + hits * 10);
      }
    }

    // --- 2. S_path: Dopasowanie typu placówki do etapu i odpowiedzi użytkownika (0 - 100) ---
    let pathMatchScore = 75;
    const pathPref = followUpAnswers?.pathPreference || 'any';

    if (pathPref === 'academic') {
      if (school.type === 'liceum' || school.type === 'uczelnia') pathMatchScore = 95;
      else if (school.type === 'technikum') pathMatchScore = 60;
      else pathMatchScore = 30;
    } else if (pathPref === 'technical') {
      if (school.type === 'technikum') pathMatchScore = 100;
      else if (school.type === 'uczelnia') pathMatchScore = 80;
      else pathMatchScore = 40;
    } else if (pathPref === 'vocational') {
      if (school.type === 'branzowa') pathMatchScore = 100;
      else if (school.type === 'technikum') pathMatchScore = 80;
      else pathMatchScore = 30;
    } else {
      // Auto-dopasowanie z educationLevel
      if (educationLevel === 'primary_7_8') {
        if (school.type === 'liceum' || school.type === 'technikum' || school.type === 'branzowa') pathMatchScore = 95;
        else pathMatchScore = 55; // Uczelnia to odleglejszy krok
      } else if (educationLevel === 'secondary' || educationLevel === 'secondary_specific') {
        if (school.type === 'uczelnia') pathMatchScore = 95;
        else pathMatchScore = 40;
      }
    }

    // --- 3. S_field: Dopasowanie domeny zainteresowań (tech, med, human, business, arts) (0 - 100) ---
    let fieldScore = 75;
    const interestField = followUpAnswers?.interestField || 'any';

    if (interestField !== 'any') {
      const profilesStr = school.profilesOrFields.join(' ').toLowerCase();
      if (interestField === 'tech') {
        if (/informatyk|program|mechatron|automatyk|robotyk|elektro|fizyk|matematyk|inżynier/.test(profilesStr)) fieldScore = 95;
        else fieldScore = 45;
      } else if (interestField === 'med') {
        if (/lekarsk|medycyn|biolog|chem|farmac|fizjoterapi|stomatolog|weterynar/.test(profilesStr)) fieldScore = 95;
        else fieldScore = 45;
      } else if (interestField === 'human') {
        if (/prawo|psycholog|dziennikar|polon|język|filolog|histori|społeczn/.test(profilesStr)) fieldScore = 95;
        else fieldScore = 45;
      } else if (interestField === 'business') {
        if (/ekonom|finans|zarządz|rachunkow|marketing|biznes/.test(profilesStr)) fieldScore = 95;
        else fieldScore = 45;
      } else if (interestField === 'arts') {
        if (/grafik|architektur|design|sztuk|multimedia|wzornictw/.test(profilesStr)) fieldScore = 95;
        else fieldScore = 45;
      }
    }

    // --- 4. S_loc: Dopasowanie lokalizacyjne (0 - 100) ---
    let locationScore = 65;
    if (targetCity && targetCity.trim()) {
      const tc = targetCity.trim().toLowerCase();
      if (school.city.toLowerCase() === tc) {
        locationScore = 100;
      } else if (school.region.toLowerCase().includes(tc) || tc.includes(school.region.toLowerCase())) {
        locationScore = 85;
      } else {
        locationScore = 50;
      }
    }

    // --- Bonus za priorytety (prestige, balance, practice) ---
    let priorityBonus = 0;
    const priority = followUpAnswers?.priorityValue;
    if (priority === 'prestige' && school.strengths?.some((s) => /ranking|olimpiad|lider|prestiż|renom/i.test(s))) {
      priorityBonus += 5;
    } else if (priority === 'practice' && (school.type === 'technikum' || school.type === 'branzowa' || school.strengths?.some((s) => /praktyk|pracodawc|laborator/i.test(s)))) {
      priorityBonus += 5;
    } else if (priority === 'balance' && school.strengths?.some((s) => /atmosfer|kameraln|sprzyjając/i.test(s))) {
      priorityBonus += 5;
    }

    // Obliczenie wagi końcowej (0 - 99%)
    const rawScore =
      W_OFFERING * offeringScore +
      W_PATH * pathMatchScore +
      W_FIELD * fieldScore +
      W_LOCATION * locationScore +
      priorityBonus;

    const finalScore = Math.max(30, Math.min(99, Math.round(rawScore)));

    const reasons: string[] = [];
    if (matchedOfferings.length > 0) {
      reasons.push(`Posiada w ofercie: ${matchedOfferings.slice(0, 2).join(', ')}`);
    }
    if (pathMatchScore >= 90) {
      reasons.push(`Idealnie odpowiada preferowanemu typowi kształcenia (${school.type})`);
    }
    if (locationScore === 100) {
      reasons.push(`Zlokalizowana w Twoim mieście docelowym (${school.city})`);
    }

    return {
      score: finalScore,
      offeringMatch: Math.round(offeringScore),
      pathMatch: Math.round(pathMatchScore),
      fieldMatch: Math.round(fieldScore),
      locationMatch: Math.round(locationScore),
      matchedOfferings,
      reasons
    };
  }

  /**
   * Zwraca listę dynamicznych pytań profilujących do doprecyzowania dopasowania
   */
  public getFollowUpQuestions() {
    return [
      {
        id: 'pathPreference',
        question: 'Jaka ścieżka kształcenia najbardziej Ci odpowiada?',
        options: [
          { value: 'any', label: 'Wszystkie opcje (otwarty wybór)' },
          { value: 'academic', label: 'Studia wyższe i wiedza akademicka (Liceum → Uczelnia)' },
          { value: 'technical', label: 'Konkretny zawód inżynieryjny + matura (Technikum)' },
          { value: 'vocational', label: 'Szybkie praktyczne wejście na rynek pracy (Szkoła branżowa)' }
        ]
      },
      {
        id: 'interestField',
        question: 'Jaki obszar tematyczny jest Ci najbliższy?',
        options: [
          { value: 'any', label: 'Wszystkie dziedziny' },
          { value: 'tech', label: 'Ścisły i technologiczny (Informatyka, Robotyka, Matematyka, Fizyka)' },
          { value: 'med', label: 'Medyczny i przyrodniczy (Lekarski, Weterynaria, Biologia, Chemia)' },
          { value: 'human', label: 'Społeczno-prawny i humanistyczny (Prawo, Psychologia, Języki obce)' },
          { value: 'business', label: 'Biznesowy i analityczny (Finanse, Ekonomia, Zarządzanie)' },
          { value: 'arts', label: 'Projektowy i kreatywny (Grafika, Architektura, Design)' }
        ]
      },
      {
        id: 'priorityValue',
        question: 'Co jest dla Ciebie najważniejsze w wybranej placówce?',
        options: [
          { value: 'any', label: 'Zrównoważony profil' },
          { value: 'prestige', label: 'Najwyższy poziom nauczania, laureaci olimpiad i prestiż' },
          { value: 'practice', label: 'Praktyki zawodowe, nowoczesne laboratoria i kontakty z firmami' },
          { value: 'balance', label: 'Wspierająca, przyjazna atmosfera i czas na własne pasje' }
        ]
      }
    ];
  }
}

export const educationDiscoveryService = new EducationDiscoveryService();
