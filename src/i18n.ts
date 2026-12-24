import { BUILDING_ORDER, BUILDINGS, MISSIONS, UNIT_ORDER, UNITS } from './engine/content';
import type { BuildingKind, CountryData, UnitKind } from './engine/types';

export type Lang = 'ru' | 'en';
export const LANG_STORAGE_KEY = '1vs1-lang';

export function loadLang(): Lang {
  try {
    return window.localStorage.getItem(LANG_STORAGE_KEY) === 'en' ? 'en' : 'ru';
  } catch {
    return 'ru';
  }
}

export function saveLang(lang: Lang): void {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* приватный режим — молча пропускаем */
  }
}

const ruDict = {
  'app.title': '1 VS 1 · СТРАНЫ',
  'scope.europe': '🇪🇺 Европа',
  'scope.world': '🌍 Весь мир',
  'picker.hint': '👆 Нажмите страну на карте, чтобы выбрать её. Карта тянется пальцем, зум — пинч или кнопки +/−. Заштрихованные страны — без соседей суши и моря, за них играть нельзя.',
  'picker.playFor': '▶ Играть за {name}',
  'picker.online': '🌐 Играть онлайн с другом',
  'picker.neighbors': 'соседей',
  'picker.islandToast': '🚫 {name} — изолированная страна без сухопутных и морских соседей, играть за неё нельзя.',
  'settings.title': '⚙️ Настройки',
  'settings.language': 'Язык интерфейса',
  'settings.close': 'Готово',
  'hud.regions': '{n} рег.',
  'hud.campaignDone': '🏆 Кампания пройдена',
  'hud.mission': '🎯 {cur}/{total} {title}',
  'hud.speed': '⏩ ×{n}',
  'hud.speedTitle': 'Скорость игры задаёт хост',
  'aria.speed': 'Скорость игры',
  'aria.restart': 'Новая игра',
  'aria.exit': 'В меню выбора страны',
  'toast.noConnection': '📡 Нет связи с хостом — действие не отправлено',
  'toast.unreachable': '🎯 Эта страна сейчас недостижима для выбранных войск.',
  'target.bar.shell': '🎯 Обстрел из «{from}»',
  'target.bar.strike': '✈️ Авиаудар из «{from}»',
  'target.bar.move': '➜ Марш из «{from}»',
  'target.hint': 'Нажмите страну-цель на карте (подсвечены достижимые)',
  'target.cancel': '✕ Отмена',
  'target.all': 'Все',
  'panel.yours': 'Ваш регион',
  'panel.ally': 'Союзник 🤝 · {name}',
  'panel.war': '⚔️ Война · {name}',
  'panel.neutral': 'Нейтрал · {name}',
  'panel.objects': 'объектов: {n}',
  'panel.close': 'Закрыть панель',
  'panel.tabs': 'Разделы региона',
  'hire.qty': 'Количество найма',
  'online.modeAria': 'Режим онлайн-лобби',
  'panel.oilNote': '🛢 Нефтяной регион: нефть ● здесь особенно выгодна, а завод ◼ с ней даёт +20% золота.',
  'panel.maxNote': 'Максимум 6 объектов в регионе.',
  'tab.army': '🎖 Армия',
  'tab.hire': '➕ Найм',
  'tab.build': '🏗 Стройка',
  'section.army': 'Армия',
  'section.hire': 'Найм',
  'section.build': 'Строительство',
  'unit.stats': 'атака {a} · защита {d}',
  'unit.move': '➜ Отправить',
  'unit.strike': '✈️ Удар',
  'unit.shell': '🎯 Обстрел',
  'hire.button': 'Нанять',
  'hire.lockedNeed': 'нужен {building}',
  'build.costTime': 'строится {pct}%',
  'enemy.garrisonAlly': 'Гарнизон союзника',
  'enemy.garrisonWar': 'Гарнизон врага',
  'enemy.garrison': 'Гарнизон',
  'enemy.empty': '🎉 Гарнизон пуст — регион легко захватить.',
  'enemy.defBonus': '🛡️ Оборона усилена зданиями на {pct}%.',
  'enemy.hint': 'Выберите свой регион с армией, нажмите «➜ Отправить» или «✈️ Удар», затем эту страну. Артиллерию можно оставить дома и нажать «🎯 Обстрел» (2 перехода).',
  'diplo.propose': '🤝 Предложить союз · {cost}💰',
  'diplo.break': '💔 Разорвать союз (бот затаит обиду)',
  'diplo.notAdjacent': 'Союз предлагается только соседним странам — сначала приблизьтесь к границе.',
  'diplo.allyNote': 'Союзник: ваши армии свободно проходят через его регионы и могут остаться гарнизоном, торговля продолжается.',
  'rail.missions': '🎯 Кампания',
  'rail.stats': '📊 Статистика',
  'rail.help': '❓ Как играть',
  'rail.missionsAria': 'Миссии кампании',
  'rail.statsAria': 'Статистика',
  'rail.helpAria': 'Как играть',
  'rail.close': 'Закрыть',
  'stats.regions': '🏴 Регионов:',
  'stats.income': '💰 Доход:',
  'stats.perSec': '/с',
  'stats.buildings': '🏗 Зданий построено:',
  'stats.battles': '⚔️ Выиграно боёв:',
  'stats.captured': '🏴 Захвачено регионов:',
  'stats.recruited': '🎖 Всего нанято:',
  'help.goal': 'Цель: выполняйте миссии кампании (🎯 в HUD) и не дайте захватить все свои регионы.',
  'help.region': 'Свой регион: вкладки «Найм» и «Стройка». Нефтяной регион помечен 🛢 — нефть + завод дают синергию.',
  'help.attack': 'Атака: «➜ Отправить» у войск и тап по цели. Артиллерия 🎯 бьёт на 2 перехода без захвата, авиация ✈️ — на 4 и возвращается.',
  'help.sea': 'Море: переход через пролив — только из региона с портом ◆.',
  'help.ally': 'Союз: 250💰 соседу в его панели. Союзники зелёные: через них можно маршировать. Торговля с мирными соседями даёт золото.',
  'help.speed': 'Скорость: кнопки ⏸ ▶ ▶▶ ▶▶▶ вверху. В онлайне скоростью рулит хост.',
  'over.defeatTitle': '💀 Поражение',
  'over.defeatText': 'Все ваши регионы захвачены врагом.',
  'over.again': '↺ Играть ещё раз',
  'over.another': '🗺️ Другая страна',
  'over.victoryCampaign': 'Кампания из 7 миссий пройдена — вы стали региональной державой!',
  'over.victoryMap': 'Вы захватили все страны на этой карте!',
  'over.victoryTitle': '🏆 Победа!',
  'over.continue': 'Продолжить',
  'over.newGame': '↺ Новая игра',
  'online.title': '🌐 Онлайн-матч',
  'online.back': 'Назад к выбору страны',
  'conn.on': '● онлайн',
  'conn.connecting': '● подключение…',
  'conn.off': '● нет подключения',
  'online.serverLabel': 'Адрес релей-сервера',
  'online.hint': 'Для локальной сети после npm run server: ws://192.168.1.10:8787. Бесплатный Render засыпает без нагрузки — первый коннект может подождать до 60 с.',
  'online.tabHost': '🏠 Создать комнату',
  'online.tabGuest': '🚪 Войти по коду',
  'online.scopeAria': 'Масштаб карты',
  'online.hostYour': 'Ваша страна: {name}. Гость сможет выбрать только соседнюю с ней.',
  'online.hostPick': 'Нажмите свою страну на карте, затем создайте комнату.',
  'online.createRoom': '🎮 Создать комнату',
  'online.codeLabel': 'Код комнаты от хоста',
  'online.joinNote': 'После входа хост пришлёт масштаб карты — останется выбрать соседнюю с его страной страну.',
  'online.join': '🚪 Войти в комнату',
  'online.waitShare': 'Сообщите этот код другу:',
  'online.waitGuest': 'Ждём, пока гость введёт код и выберет соседнюю страну…',
  'online.cancelRoom': '✕ Отменить комнату',
  'online.guestPickHead': 'Хост играет за {name}. Выберите соседнюю с ней страну — остальные недоступны.',
  'online.playFor': '▶ Играть за {name}',
  'online.chooseCountry': 'Выберите страну на карте',
  'online.exit': '✕ Выйти',
  'online.waitStart': '⏳ Ждём старт матча от хоста…',
  'online.cancel': '✕ Отмена',
  'online.lobbyError': '«{target}» не соседствует с «{mine}». Старт возможен только соседними странами — выберите другую.',
  'st.connected': 'Подключено к релей-серверу',
  'st.hosted': 'Комната создана! Сообщите код другу — и ждите его подключения.',
  'st.joined': 'Вы в комнате у хоста. Ждём параметры матча…',
  'st.peerJoined': 'Гость подключился! Ждём его выбор соседней страны…',
  'st.peerLeft': 'Второй игрок отключился. Матч заморожен на стороне гостя; хост может продолжать с ботами.',
  'st.lobbySent': 'Хост ждёт выбор вашей страны на карте',
  'st.waitingStart': 'Страна выбрана. Ждём старт матча от хоста…',
  'st.matchStarted': 'Матч идёт',
  'st.connecting': 'Подключаемся к серверу… Бесплатный Render может просыпаться до 60 секунд.',
  'st.peerGone': '⚠️ Второй игрок отключился',
  'st.peerBye': '⚠️ Второй игрок вышел из матча',
  'err.enterCode': 'Введите код комнаты от хоста (6 символов).',
  'offer.text': 'предлагает союз!',
  'offer.accept': 'Принять',
  'offer.decline': 'Отклонить',
  'map.zoomIn': 'Приблизить',
  'map.zoomOut': 'Отдалить',
  'map.home': 'Сбросить вид',
  'map.label': 'Карта',
} as const;

export type TKey = keyof typeof ruDict;

const enDict: Record<TKey, string> = {
  'app.title': '1 VS 1 · COUNTRIES',
  'scope.europe': '🇪🇺 Europe',
  'scope.world': '🌍 Whole World',
  'picker.hint': '👆 Tap a country on the map to choose it. Drag to pan, pinch or use +/− to zoom. Hatched countries have no land or sea neighbours and cannot be played.',
  'picker.playFor': '▶ Play as {name}',
  'picker.online': '🌐 Play online with a friend',
  'picker.neighbors': 'neighbours',
  'picker.islandToast': '🚫 {name} is isolated — no land or sea neighbours, cannot be played.',
  'settings.title': '⚙️ Settings',
  'settings.language': 'Interface language',
  'settings.close': 'Done',
  'hud.regions': '{n} reg.',
  'hud.campaignDone': '🏆 Campaign complete',
  'hud.mission': '🎯 {cur}/{total} {title}',
  'hud.speed': '⏩ ×{n}',
  'hud.speedTitle': 'Game speed is set by the host',
  'aria.speed': 'Game speed',
  'aria.restart': 'New game',
  'aria.exit': 'Back to country selection',
  'toast.noConnection': '📡 No connection to host — action not sent',
  'toast.unreachable': '🎯 That country is currently out of range for the selected troops.',
  'target.bar.shell': '🎯 Shelling from “{from}”',
  'target.bar.strike': '✈️ Air strike from “{from}”',
  'target.bar.move': '➜ March from “{from}”',
  'target.hint': 'Tap a target country on the map (reachable ones are highlighted)',
  'target.cancel': '✕ Cancel',
  'target.all': 'All',
  'panel.yours': 'Your region',
  'panel.ally': 'Ally 🤝 · {name}',
  'panel.war': '⚔️ At war · {name}',
  'panel.neutral': 'Neutral · {name}',
  'panel.objects': 'objects: {n}',
  'panel.close': 'Close panel',
  'panel.tabs': 'Region sections',
  'hire.qty': 'Recruit amount',
  'online.modeAria': 'Online lobby mode',
  'panel.oilNote': '🛢 Oil region: oil ● is extra profitable here, and a Factory ◼ with it gives +20% gold.',
  'panel.maxNote': 'Maximum 6 objects per region.',
  'tab.army': '🎖 Army',
  'tab.hire': '➕ Recruit',
  'tab.build': '🏗 Build',
  'section.army': 'Army',
  'section.hire': 'Recruit',
  'section.build': 'Construction',
  'unit.stats': 'attack {a} · defense {d}',
  'unit.move': '➜ Send',
  'unit.strike': '✈️ Strike',
  'unit.shell': '🎯 Shell',
  'hire.button': 'Recruit',
  'hire.lockedNeed': 'requires {building}',
  'build.costTime': 'building {pct}%',
  'enemy.garrisonAlly': 'Ally garrison',
  'enemy.garrisonWar': 'Enemy garrison',
  'enemy.garrison': 'Garrison',
  'enemy.empty': '🎉 Garrison is empty — easy to capture.',
  'enemy.defBonus': '🛡️ Defense boosted by buildings by {pct}%.',
  'enemy.hint': 'Select your region with an army, press “➜ Send” or “✈️ Strike”, then this country. Artillery can stay home and use “🎯 Shell” (2 hops).',
  'diplo.propose': '🤝 Propose alliance · {cost}💰',
  'diplo.break': '💔 Break alliance (the bot will hold a grudge)',
  'diplo.notAdjacent': 'Alliances can only be offered to neighbouring countries — move closer to the border first.',
  'diplo.allyNote': 'Ally: your armies march freely through their regions and can stay as garrison, trade continues.',
  'rail.missions': '🎯 Campaign',
  'rail.stats': '📊 Statistics',
  'rail.help': '❓ How to play',
  'rail.missionsAria': 'Campaign missions',
  'rail.statsAria': 'Statistics',
  'rail.helpAria': 'How to play',
  'rail.close': 'Close',
  'stats.regions': '🏴 Regions:',
  'stats.income': '💰 Income:',
  'stats.perSec': '/s',
  'stats.buildings': '🏗 Buildings built:',
  'stats.battles': '⚔️ Battles won:',
  'stats.captured': '🏴 Regions captured:',
  'stats.recruited': '🎖 Troops recruited:',
  'help.goal': 'Goal: complete campaign missions (🎯 in the HUD) and do not let the enemy capture all your regions.',
  'help.region': 'Your region: use the Recruit and Build tabs. Oil regions are marked 🛢 — oil + factory synergy.',
  'help.attack': 'Attack: press “➜ Send” on troops and tap the target. Artillery 🎯 shells 2 hops away without capturing, aviation ✈️ strikes 4 hops away and returns.',
  'help.sea': 'Sea: crossing a strait requires a ready Port ◆ in the departure region.',
  'help.ally': 'Alliance: 250💰 to a neighbour in their panel. Allies are green: you can march through their regions. Trade with peaceful neighbours earns gold.',
  'help.speed': 'Speed: ⏸ ▶ ▶▶ ▶▶▶ buttons at the top. In online matches the host controls speed.',
  'over.defeatTitle': '💀 Defeat',
  'over.defeatText': 'All your regions have been captured by the enemy.',
  'over.again': '↺ Play again',
  'over.another': '🗺️ Another country',
  'over.victoryCampaign': 'The 7-mission campaign is complete — you are a regional power!',
  'over.victoryMap': 'You captured every country on this map!',
  'over.victoryTitle': '🏆 Victory!',
  'over.continue': 'Continue',
  'over.newGame': '↺ New game',
  'online.title': '🌐 Online match',
  'online.back': 'Back to country selection',
  'conn.on': '● online',
  'conn.connecting': '● connecting…',
  'conn.off': '● not connected',
  'online.serverLabel': 'Relay server address',
  'online.hint': 'On a local network after npm run server: ws://192.168.1.10:8787. Free Render sleeps when idle — the first connection may take up to 60 seconds.',
  'online.tabHost': '🏠 Create room',
  'online.tabGuest': '🚪 Join by code',
  'online.scopeAria': 'Map scale',
  'online.hostYour': 'Your country: {name}. The guest can only pick a neighbouring country.',
  'online.hostPick': 'Tap your country on the map, then create a room.',
  'online.createRoom': '🎮 Create room',
  'online.codeLabel': 'Room code from the host',
  'online.joinNote': 'After joining, the host will send the map scale — then pick a country neighbouring theirs.',
  'online.join': '🚪 Join room',
  'online.waitShare': 'Share this code with your friend:',
  'online.waitGuest': 'Waiting for the guest to enter the code and pick a neighbouring country…',
  'online.cancelRoom': '✕ Cancel room',
  'online.guestPickHead': 'The host plays as {name}. Pick a neighbouring country — the rest are unavailable.',
  'online.playFor': '▶ Play as {name}',
  'online.chooseCountry': 'Pick a country on the map',
  'online.exit': '✕ Leave',
  'online.waitStart': '⏳ Waiting for the host to start the match…',
  'online.cancel': '✕ Cancel',
  'online.lobbyError': '“{target}” is not adjacent to “{mine}”. Matches can only start between neighbouring countries — pick another.',
  'st.connected': 'Connected to the relay server',
  'st.hosted': 'Room created! Share the code with your friend and wait for them to join.',
  'st.joined': 'You are in the host’s room. Waiting for match parameters…',
  'st.peerJoined': 'Guest joined! Waiting for their country pick…',
  'st.peerLeft': 'The second player disconnected. The guest’s view is frozen; the host may continue against the bots.',
  'st.lobbySent': 'The host is waiting for your country pick on the map',
  'st.waitingStart': 'Country picked. Waiting for the host to start the match…',
  'st.matchStarted': 'Match is on',
  'st.connecting': 'Connecting to the server… Free Render may take up to 60 seconds to wake up.',
  'st.peerGone': '⚠️ The other player disconnected',
  'st.peerBye': '⚠️ The other player left the match',
  'err.enterCode': 'Enter the host’s room code (6 characters).',
  'offer.text': 'proposes an alliance!',
  'offer.accept': 'Accept',
  'offer.decline': 'Decline',
  'map.zoomIn': 'Zoom in',
  'map.zoomOut': 'Zoom out',
  'map.home': 'Reset view',
  'map.label': 'Map',
};

export type TFn = (key: TKey, params?: Record<string, string | number>) => string;

export function makeT(lang: Lang): TFn {
  const dict: Record<TKey, string> = lang === 'ru' ? (ruDict as Record<TKey, string>) : enDict;
  return (key, params) => {
    let s = dict[key];
    if (params) {
      for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
    }
    return s;
  };
}

// ---------- Локализованный контент баланса ----------

const ruBuildings = {} as Record<BuildingKind, { name: string; desc: string }>;
for (const k of BUILDING_ORDER) ruBuildings[k] = { name: BUILDINGS[k].name, desc: BUILDINGS[k].desc };

const ruUnits = {} as Record<UnitKind, { name: string; desc: string }>;
for (const k of UNIT_ORDER) ruUnits[k] = { name: UNITS[k].name, desc: UNITS[k].desc };

export const BUILDING_I18N: Record<Lang, Record<BuildingKind, { name: string; desc: string }>> = {
  ru: ruBuildings,
  en: {
    city: { name: 'City', desc: '+3 gold/s, +3 pop/s, +15% defense' },
    factory: { name: 'Factory', desc: '+5 gold/s' },
    warIndustry: { name: 'Military Industry', desc: '+6 pop/s, unlocks tanks' },
    oil: { name: 'Oil', desc: '+7 gold/s' },
    port: { name: 'Port', desc: '+2 gold/s, sea crossings through straits' },
    airbase: { name: 'Airbase', desc: '+20% defense, unlocks aviation' },
  },
};

export const UNIT_I18N: Record<Lang, Record<UnitKind, { name: string; desc: string }>> = {
  ru: ruUnits,
  en: {
    infantry: { name: 'Infantry', desc: 'Cheap, strong on defense' },
    tanks: { name: 'Tanks', desc: 'Expensive, break the frontline. Requires Military Industry ▲' },
    artillery: { name: 'Artillery', desc: 'Shells across a region (2 hops), weak on defense' },
    aviation: { name: 'Aviation', desc: 'Air strike and return. Requires Airbase ✦' },
  },
};

export const MISSIONS_I18N: Record<Lang, { title: string; desc: string }[]> = {
  ru: MISSIONS,
  en: [
    { title: 'Construction', desc: 'Build any building to completion' },
    { title: 'Economy', desc: 'Gold income at least 12/s' },
    { title: 'Army', desc: 'Field 20 troops in total' },
    { title: 'Expansion', desc: 'Own 3 regions' },
    { title: 'Infrastructure', desc: 'Build a Port ◆ and an Airbase ✦' },
    { title: 'First Victory', desc: 'Win a battle: capture a region or wipe a garrison' },
    { title: 'Regional Power', desc: 'Own 6 regions' },
  ],
};

export const countryDisplayName = (c: CountryData, lang: Lang): string =>
  (lang === 'ru' ? c.nameRu : c.name);

/** Карта RU→EN названий стран для перевода текстов движка (имена вшиты в события/ошибки). */
export function countryNameSwapMap(countries: CountryData[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of countries) {
    if (c.nameRu !== c.name) m.set(c.nameRu, c.name);
  }
  return m;
}

// ---------- Перевод текстов движка/релея на отображении ----------

const EXACT: Record<string, string> = {
  'Игрок или регион не найден': 'Player or region not found',
  'Игрок не найден': 'Player not found',
  'Игрок выбыл': 'Player is eliminated',
  'Строить можно только в своём регионе': 'You can only build in your own region',
  'В регионе уже 6 объектов': 'Region already has 6 objects',
  'Нанимать войска можно только у себя': 'You can only recruit troops at home',
  'Количество должно быть больше нуля': 'Amount must be above zero',
  'Отправлять войска можно только из своего региона': 'Troops can only be sent from your own region',
  'Выберите другую страну назначения': 'Pick a different destination country',
  'Авиация не бьёт по своим регионам — выберите вражескую страну': 'Aviation does not strike your own regions — pick an enemy country',
  'Авиация не бьёт по союзникам': 'Aviation does not strike allies',
  'Не найти маршрут для авиации': 'No air route found',
  'Нет пути: морской переход требует готовый порт ◆ в регионе отправления': 'No path: a sea crossing requires a ready Port ◆ in the departure region',
  'Не найти путь к выбранной стране': 'No path to the selected country',
  'Обстрел можно вести только из своего региона': 'Shelling can only be done from your own region',
  'Выберите другую страну для обстрела': 'Pick a different country to shell',
  'Не хватает артиллерии в этом регионе': 'Not enough artillery in this region',
  'Нельзя обстреливать свои регионы': 'Cannot shell your own regions',
  'Нельзя обстреливать союзника — он под защитой договора': 'Cannot shell an ally — they are protected by the treaty',
  'Нельзя заключить союз с самим собой': 'Cannot ally with yourself',
  'Вы уже союзники': 'You are already allies',
  'Союз возможен только с соседней страной': 'Alliances are only possible with a neighbouring country',
  'Предложение уже отправлено — ждите ответа': 'Offer already sent — wait for a reply',
  'Вам уже предложен союз — ответьте на него выше на карте': 'They already offered you an alliance — answer it in the offers above',
  'Предложение не найдено — оно истекло или уже обработано': 'Offer not found — it expired or was already handled',
  'У вас нет союза с этим игроком': 'You have no alliance with this player',
  '🏆 Кампания пройдена! Все 7 миссий выполнены.': '🏆 Campaign complete! All 7 missions done.',
  'Комната не найдена: хост ещё не создал её или сервер перезапущен': 'Room not found: the host has not created it yet or the server restarted',
  'В комнате уже есть второй игрок': 'The room already has a second player',
  'Комната уже создана на другом устройстве': 'Room already created on another device',
  'Неверный код комнаты': 'Invalid room code',
  'Введите адрес релей-сервера, например wss://1vs1-relay.onrender.com':
    'Enter a relay server address, e.g. wss://1vs1-relay.onrender.com',
  'Некорректный адрес сервера — проверьте запись, например wss://my-relay.onrender.com':
    'Invalid server address — check the entry, e.g. wss://my-relay.onrender.com',
  'Некорректный адрес сервера: не указан хост': 'Invalid server address: no host specified',
  'Соединение с сервером закрыто': 'Connection to the server closed',
  'Ошибка релея': 'Relay error',
  'Хост ещё не готов принять действие': 'The host is not ready to accept actions yet',
  'Действие отклонено хостом': 'Action rejected by the host',
  '⚠️ Второй игрок отключился': '⚠️ The other player disconnected',
  '⚠️ Второй игрок вышел из матча': '⚠️ The other player left the match',
};

const NUMERIC_TEMPLATES: [RegExp, string][] = [
  [/^Не хватает золота: нужно (\d+)$/, 'Not enough gold: need $1'],
  [/^Не хватает населения: нужно (\d+)$/, 'Not enough population: need $1'],
  [/^Авиация долетает только на (\d+) перехода \(нужно (\d+)\)$/, 'Aviation only reaches $1 hops away (needs $2)'],
  [/^Артиллерия бьёт максимум на (\d+) перехода$/, 'Artillery hits at most $1 hops away'],
  [/^В регионе нет (\d+) ед\. войск этого вида$/, 'Not enough troops of this type here ($1)'],
  [/^Нужно (\d+)💰 на предложение союза$/, 'An alliance offer costs $1💰'],
];

const PHRASE_SWAPS: [string, string][] = [
  [': гарнизон уничтожен с воздуха!', ': garrison wiped from the air!'],
  [': гарнизон обстрелян и уничтожен!', ': garrison shelled and wiped!'],
  [': гарнизон уничтожен!', ': garrison wiped!'],
  [': гарнизон уничтожен', ': garrison wiped'],
  [': оборона устояла, армия отступила', ': defense held, army retreated'],
  [': авиаудар отбит', ': air strike repelled'],
  [': обстрел отбит', ': shelling repelled'],
  [': оборона устояла', ': defense held'],
  [': армия разбита', ': army destroyed'],
  ['🎯 Обстрел', '🎯 Shelling'],
  ['✈️ Авиаудар по', '✈️ Air strike on'],
  ['Захвачена страна ', 'Captured country '],
  [' захвачена врагом!', ' captured by the enemy!'],
  ['⛵ Марш остановлен в ', '⛵ March halted in '],
  [': для морского перехода нужен порт ◆', ': a ready Port ◆ is required for the sea crossing'],
  ['✅ Миссия выполнена: ', '✅ Mission complete: '],
  ['. Следующая: ', '. Next: '],
  ['Союз заключён: ', 'Alliance formed: '],
  [' отклонил ваше предложение союза', ' rejected your alliance offer'],
  [' отклонил предложение союза', ' rejected the alliance offer'],
  ['🤝 Предложение союза отправлено: ', '🤝 Alliance offer sent to: '],
  [' разорвал союз с ', ' broke the alliance with '],
  [' предлагает союз!', ' proposes an alliance!'],
  [' требует готовое здание: ', ' requires a ready building: '],
  [' готов: ', ' is ready: '],
  [' уничтожен!', ' destroyed!'],
  ['Соединение с сервером закрыто: ', 'Connection to the server closed: '],
];

const NAME_FRAGMENTS: [string, string][] = [
  ['Вы (хост)', 'You (host)'],
  ['Военпром', 'Military Industry'],
  ['Авиабаза', 'Airbase'],
  ['Артиллерия', 'Artillery'],
  ['Пехота', 'Infantry'],
  ['Завод', 'Factory'],
  ['Танки', 'Tanks'],
  ['Город', 'City'],
  ['Нефть', 'Oil'],
  ['Порт', 'Port'],
  ['Авиация', 'Aviation'],
  ['Гость', 'Guest'],
  ['Вы', 'You'],
];

const REGEX_AFTER_NAMES: [RegExp, string][] = [
  [/^«(.+)» не соседствует с «(.+)»\. Старт возможен только соседними странами — выберите другую\.$/,
    '“$1” is not adjacent to “$2”. Matches can only start between neighbouring countries — pick another.'],
];

/**
 * Перевод готовых русских строк движка/релея при отображении (EN).
 * RU — как есть. EN: точные строки → шаблоны с числами → имена стран/зданий/миссий → фразы.
 */
export function localizeEngineText(
  text: string, lang: Lang, countryNames?: ReadonlyMap<string, string>,
): string {
  if (lang === 'ru') return text;
  const exact = EXACT[text];
  if (exact) return exact;
  for (const [re, tpl] of NUMERIC_TEMPLATES) {
    if (re.test(text)) return text.replace(re, tpl);
  }
  let out = text;
  const fragments: [string, string][] = [...NAME_FRAGMENTS];
  if (countryNames) {
    for (const [ru, en] of countryNames) fragments.push([ru, en]);
  }
  for (const m of MISSIONS) {
    fragments.push([m.title, MISSIONS_I18N.en[MISSIONS.indexOf(m)]?.title ?? m.title]);
    fragments.push([m.desc, MISSIONS_I18N.en[MISSIONS.indexOf(m)]?.desc ?? m.desc]);
  }
  fragments.sort((a, b) => b[0].length - a[0].length);
  for (const [from, to] of fragments) {
    if (from && out.includes(from)) out = out.split(from).join(to);
  }
  for (const [from, to] of PHRASE_SWAPS) {
    if (out.includes(from)) out = out.split(from).join(to);
  }
  for (const [re, tpl] of REGEX_AFTER_NAMES) {
    if (re.test(out)) out = out.replace(re, tpl);
  }
  return out;
}
