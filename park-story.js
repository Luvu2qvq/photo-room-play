export const parkStops = [
  {
    scene: 'park-path', walkTime: 27,
    lines: [
      { after: .06, text: '那件红外套……我以前在哪儿见过？', thought: true, duration: 4100 },
      { after: .28, text: '慢点儿，别跑。', at: [.57, .43, 9], noise: 0, duration: 3700 },
      { after: .49, text: '我没跑啊……她怎么还用那个口气跟我说话？', thought: true, duration: 4800 },
    ],
  },
  {
    scene: 'park-bench', walkTime: 33,
    lines: [
      { after: .04, text: '刚才还在树下……怎么已经走到那儿了？', thought: true, duration: 4300 },
      { after: .23, text: '走累了？过来坐会儿。', at: [.58, .38, 7], noise: 1, duration: 4400 },
      { after: .43, text: '明明每回都是他自己想坐。', thought: true, duration: 4100 },
      { after: .61, text: '爸？', duration: 2650 },
    ],
  },
  {
    scene: 'park-rail', walkTime: 37,
    lines: [
      { after: .05, text: '这回，他们好像在等我。', thought: true, duration: 4200 },
      { after: .20, text: '怎么又站那么远？过来，咱们拍一张。', at: [.39, .39, 3.6], noise: 0, duration: 4700 },
      { after: .36, text: '你们拍吧，我给你们拍。', duration: 3500 },
      { after: .52, text: '相机放那儿就行。你站这儿。', at: [.60, .38, 3.9], noise: 1, duration: 4600 },
      { after: .68, text: '往他们中间走。', thought: true, duration: 4500 },
    ],
  },
];
