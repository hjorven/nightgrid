// Source dictionary. Comments with a number give the maximum length for tight fields (buttons, chips, bar row).
export const en = {
  title: 'Nightgrid',
  subtitle: 'an idle game about lighting up a dark land',
  // tabs
  tabGen: 'Generate', tabCon: 'Consume', tabGrid: 'Grid', tabTech: 'Tech',
  // bar
  supply: 'Supply', demand: 'Demand',
  inBand: 'in band', tight: 'tight', brownout: 'brownout', surplus: 'surplus', exporting: 'exporting',
  barLabel: 'Supply against demand',
  // quantity
  qty: 'Amount', qtyNext: 'Next', qtyMax: 'Max',
  // list
  buy: 'Buy', withPower: '+ with power', upgradeTier: 'Upgrade tier', unlocksWith: 'Unlocks with {x}',
  costsStarA: 'costs star a', tapAgain: 'Tap again – gives up star a',
  allConnected: 'all connected', perSec: '/s', of: 'of', connected: 'connected',
  needsMore: 'Needs {w} more: {n} {g}', orStorage: ' · or storage + solar',
  bundleOf: 'incl. {x}',
  upgradeWarn: 'needs about {w} more',
  // regions
  substation: 'Substation', toRegion: 'Substation to {x}', regionCost: 'Substation',
  subseaCable: 'incl. subsea cable',
  // crank
  crank: 'Crank', crankHint: 'Tap the crank', holdHint: 'tap or hold',
  gearing: 'Gearing', gearingDesc: 'crank power ×2', flywheel: 'Iron flywheel', flywheelDesc: 'swing fades slower',
  // lines
  lines: 'Lines', lineTier: 'Line tier', lossNow: 'line loss {x}',
  line0: 'Wooden poles', line1: 'Copper wire', line2: 'Steel pylons', line3: 'High voltage', line4: 'Superconductor',
  // storage
  storage: 'Storage', fillStorage: 'Fill storage', fillStorageOn: 'charges to 100 % while you play',
  fillStorageOff: 'charges to 50 %', storageLevel: 'Storage {x}',
  // crew
  buildCrew: 'Build crew', buildCrewDesc: 'connects the cheapest consumer if 5 % reserve remains',
  repairCrew: 'Repair crew', repairCrewDesc: 'repairs a line after 20 s',
  // control room
  controlRoom: 'Control room', targetReserve: 'Target reserve', chargeTo: 'Charge storage up to',
  dischargeFrom: 'Discharge', dischargeShort: 'on shortage', dischargeEvening: 'evening peak only', dischargeNight: 'evening and night',
  gasBelow: 'Gas only below coverage', autoBuy: 'Auto-buy', gasLocked: 'off while star a is possible',
  windForecast: 'Wind next 30 min',
  // events
  lineDown: 'Line down – crank {n}×', crewIn: 'crew in {x}', storm: 'Storm surge – crank {n}×',
  ballChip: 'Ball lightning +25 s',
  // hints
  hintCrank: 'Tap the crank to keep the light on',
  hintFault: 'A line is down in {x}. Tap the crank there.',
  hintShort: 'Needs about {w} more: {n} {g}',
  hintPeak: 'Evening peak in {x} · forecast {p}',
  hintRegion: 'Substation to {x} is affordable',
  hintCity: 'Wind farms and storage are enough for the first city',
  hintFirstMill: 'A windmill keeps the light on by itself',
  hintBulb: 'More bulbs earn more – if there is power',
  hintStarB: 'All upgrade tiers give star b',
  hintCapital: 'Keep the capital lit a full day without a flicker',
  // headers
  sectGenerators: 'Generators', sectStorage: 'Storage', sectLand: 'Land',
  // day
  day: 'Day', peak: 'Peak', night: 'Night',
  // moments
  lit: '{x} lit', litStats: '{n} connected · {w} · {t}',
  unit1: '1 kW: about a toaster and a kettle', unit2: '1 MW: about what a small village needs', unit3: '1 GW: a large power station',
  milestoneGen: '{g}: {n} built – output doubled',
  sunrise: 'Sunrise', sunriseText: 'The sun rises for the first time. Evenings will be hungry.',
  fullDay: 'A full day without a flicker', newLand: 'New land', keepPlaying: 'Keep playing',
  landTime: 'Time', starsTitle: 'Stars',
  // stars
  starA: 'No gas plant built', starB: 'All upgrade tiers', starC: 'Capital in band for a full day',
  starStill: 'still possible', starLost: 'lost', starDone: 'done',
  starBProgress: 'upgrade tiers {a}/{b}', starCProgress: 'best {x}',
  // return
  away: 'While you were away', awayRule: '{p} income, cap {h}', catchingUp: 'Catching up…',
  earned: 'Earned', timeInBand: 'Time in band', builtByCrew: 'Built by the crew', capped: 'capped after {h}',
  storageReset: 'Fill storage switched to 50 % while you were away',
  continue: 'Continue', gameDays: '{n} game days',
  // menu
  menu: 'Menu', close: 'Close', language: 'Language', sound: 'Sound', soundMaster: 'Overall', soundFx: 'Effects',
  soundHum: 'Grid hum', soundAmb: 'Ambience', mute: 'Mute all', vibration: 'Vibration', silentSwitch: 'No sound on iPhone? Check the silent switch.',
  display: 'Display', textSize: 'Text size', brighter: 'Brighter map', alwaysNight: 'Always night view',
  reduceFlicker: 'Reduce flicker and flashes', reduceMotion: 'Less motion', batterySaver: 'Battery saver', shortcuts: 'Keyboard shortcuts',
  save: 'Save', exportSave: 'Export save', importSave: 'Import save', copyCode: 'Copy code', download: 'Download file',
  saveLink: 'Link to this save', importHint: 'Paste a save code (NG1.…)', importBtn: 'Load', importPreview: 'Load {x}? Your current game is replaced.',
  reset: 'Reset game', resetHint: 'Type RESET to delete everything', resetBtn: 'Delete',
  backup: 'Back up your save', addHome: 'Add to Home Screen', addHomeText: 'Safari deletes website data after 7 days without a visit. Add Nightgrid to your Home Screen and move your save with "Move to app".',
  moveToApp: 'Move to app', moveCopied: 'Code copied. Open Nightgrid from your Home Screen and paste it.',
  continueFromSafari: 'Continue from Safari?', continueFromSafariText: 'Paste the code from "Move to app" in Safari.',
  about: 'About', version: 'Version', repo: 'Source code', portfolio: 'More by Jorven',
  simplified: 'Simplified map (WebGL2 unavailable)', newVersion: 'New version available – reload',
  otherTab: 'Nightgrid is open in another tab', playHere: 'Play here',
  savedFromPrev: 'The save was damaged. The previous copy was loaded.',
  land: 'Land', lands: 'Lands', chooseLand: 'Choose a land', play: 'Play', replay: 'Play again', best: 'Best', locked: 'Locked',
  stats: 'Stats', statsDays: 'Last 3 game days', share: 'Share by generator', losses: 'Line losses', exportStat: 'Export',
  fuel: 'Gas fuel paid', storeSolar: 'Storage per solar field', inBandShare: 'Time in band (while playing)',
  shareImage: 'Share picture', patents: 'Patents', techTree: 'Tech', techIncome: 'Income', techGrid: 'Grid', techStart: 'Start',
  level: 'level {a}/{b}', bought: 'bought',
  // techs
  tech_nw: 'Grid mastery', tech_nw_d: 'all income ×1.15 per level',
  tech_ing: 'Engineering school', tech_ing_d: 'generators −10 % per level',
  tech_kupfer: 'Copper lore', tech_kupfer_d: 'line loss −3 points',
  tech_bautrupp: 'Fast build crews', tech_bautrupp_d: 'build crew from the hamlet',
  tech_leitstelle: 'Early control room', tech_leitstelle_d: 'control room from small towns',
  tech_akkus: 'Better batteries', tech_akkus_d: 'storage efficiency 95 %',
  tech_vorsprung: 'Head start', tech_vorsprung_d: 'new lands start with hamlet and valley farms and 1,000 thaler',
  // mechanics
  dike: 'Dike', dikeDesc: 'protects {x} from storm surges', lineCooling: 'Line cooling', lineCoolingDesc: 'halves the midday heat loss',
  passLine: 'Pass line', passLineDesc: 'removes the extra loss over the pass to {x}',
  mechCoast: 'Storm surges hit the coast. Dikes protect for good. Tidal basins follow a 12-minute tide.',
  mechDunes: 'Heat raises line losses at midday. Line cooling helps, batteries are cheap.',
  mechHighlands: 'Pumped storage comes early, cheap and large. Passes cost extra loss until a pass line is built.',
  mechIsles: 'Islands need a subsea cable with their substation. Cables lose 4 points.',
  mechVale: 'The basic game: a temperate valley.',
  tideIn: 'tide rising', tideOut: 'tide falling',
  // world
  world: 'World grid', worldIntro: 'Connect the lands on the globe. The day side powers the night side.',
  worldLink: 'Link {a} – {b}', worldDone: 'The whole world is lit', freeMode: 'Free play',
  worldWeak: 'Weakest now: {x}', worldSolar: 'Solar belt', worldStorage: 'Storage', worldLevel: 'Level', worldLinks: 'Interconnectors',
  worldGap: 'Next gap: {x} in {n} s, {w} short', worldProof: 'A full world day is safe – running it ×{n}',
  tapAgainLand: 'Tap again – {x} starts over',
  worldCoverage: 'Night coverage', worldGoal: 'Keep every land lit through a full world day',
  // misc
  thaler: 'thaler', poor: 'Not enough thaler',
  ariaBuy: 'Buy {n} {x}, {p} thaler, {e}',
  adds: 'adds {x}', earns: 'earns {x}',
  reloadHint: 'Reload',
  skip: 'Skip',
  loading: 'Loading…',
};
export type Dict = typeof en;
