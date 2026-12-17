// Цвета сцены песни. Один объект — один облик: «Космос»; «Студия» встанет рядом на этапе 1Б, рисование менять не придётся.
export const SPACE = {
  id: 'space',
  ok: '#2fd47a', no: '#ff4d57', off: '#8d94b5',
  okBadge: '#1fae63', noBadge: '#d8394a', badgeEdge: '#141b58',
  shade: '#05071f', inkDark: '#10153c',
  noteShadow: 'rgba(4, 6, 24, .42)', noteShine: 'rgba(255, 255, 255, .34)',
  band: [[0, 'rgba(38, 52, 138, .84)'], [0.5, 'rgba(20, 27, 88, .87)'], [1, 'rgba(11, 15, 56, .93)']],
  bandEdge: 'rgba(170, 215, 255, .55)', past: 'rgba(4, 6, 26, .34)',
  beat: 'rgba(255, 255, 255, .06)', bar: 'rgba(255, 255, 255, .3)', barText: '#aebcff', syllable: '#cfdcff',
  beam: 'rgba(190, 232, 255, .3)', stringShadow: 'rgba(0, 0, 0, .4)',
  neckBox: 'rgba(10, 15, 56, .74)', neckHead: ['#43306e', '#251a49'], neckText: '#e6ecff',
  wood: [[0, '#7a4a2c'], [0.12, '#5b3520'], [0.55, '#472917'], [1, '#2d180d']], grain: ['#1c0d05', '#b5794e'],
  fret: ['#8f94a3', '#f4f6ff', '#777c8c'], fretShadow: 'rgba(0, 0, 0, .35)', dot: 'rgba(240, 232, 214, .5)',
  nut: ['#cfc4ab', '#fffaf0', '#b8ad93'], stringDark: '#20160c',
  openFill: 'rgba(8, 10, 34, .75)', pill: 'rgba(8, 10, 34, .86)', plate: 'rgba(10, 14, 48, .92)', plateNo: '#ff6b74',
  chordBox: 'rgba(200, 220, 255, .2)', up: '#ffd98a', hop: 'rgba(255, 255, 255, .75)', tech: '#ffe27a', bent: ['#fff3c4', 'rgba(20, 14, 8, .55)'],
  tags: { early: ['рано', '#ffc266'], ok: ['вовремя', '#7ef0d9'], late: ['поздно', '#ff9bd2'] }, tagEdge: 'rgba(8, 12, 44, .85)',
};
