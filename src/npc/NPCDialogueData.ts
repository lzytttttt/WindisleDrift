import type { DialogueContext, DialoguePage, NPCId } from './NPCTypes';

function done(ctx: DialogueContext, questId: string): boolean {
  return ctx.completedDeliveries.includes(questId);
}

function completedCount(ctx: DialogueContext): number {
  return ctx.completedDeliveries.length;
}

const bye = { label: '挥手告别', action: 'CLOSE' as const };

export function buildDialogue(id: NPCId, ctx: DialogueContext): DialoguePage[] {
  switch (id) {
    case 'okusu':
      return okusuDialogue(ctx);
    case 'aoi':
      return aoiDialogue(ctx);
    case 'nami':
      return namiDialogue(ctx);
    case 'shiro':
      return shiroDialogue(ctx);
    case 'tomo':
      return tomoDialogue(ctx);
    case 'mugi':
      return mugiDialogue(ctx);
    case 'guyu':
      return guyuDialogue(ctx);
    case 'qinghe':
      return qingheDialogue(ctx);
    case 'doudou':
      return doudouDialogue(ctx);
  }
}

function okusuDialogue(ctx: DialogueContext): DialoguePage[] {
  if (ctx.activeDeliveryId === 'sea_reply') {
    return [
      {
        speaker: '大樟伯',
        text: '风把你的船帆吹得鼓鼓的。你带回了灯叔的海风回信吗？',
        emote: 'happy',
      },
      {
        speaker: '大樟伯',
        text: '古樟的叶子今天一直在响，像在替整座岛说「欢迎回家」。',
        emote: 'love',
        choices: [
          { label: '交付海风邮包', action: 'COMPLETE_DELIVERY', payload: 'sea_reply' },
          { label: '再在风里坐一会儿', action: 'CLOSE' },
        ],
      },
    ];
  }
  if (done(ctx, 'sea_reply')) {
    return [
      {
        speaker: '大樟伯',
        text: '三封信都送到了。风之邮差的铃铛，已经把你记成了老朋友。',
        emote: 'happy',
      },
      {
        speaker: '大樟伯',
        text: `你收集了 ${ctx.shardCount} 枚晴风星屑，还拍下了 ${ctx.postcardCount} 张明信片。慢慢来，路还长着呢。`,
        emote: 'think',
        choices: [
          { label: '请大樟伯呼唤天气', action: 'CYCLE_WEATHER' },
          { label: '看看古樟的树洞', action: 'CLOSE' },
          bye,
        ],
      },
    ];
  }
  if (ctx.activeDeliveryId) {
    return [
      {
        speaker: '大樟伯',
        text: '车顶的货物轻轻晃着，像一句还没说完的话。别急，收件人会在风里等你。',
        emote: 'happy',
      },
      {
        speaker: '大樟伯',
        text: '如果忘了路，就按 G 翻开旅行手账。风会记得每一段旅程。',
        choices: [
          { label: '请大樟伯呼唤天气', action: 'CYCLE_WEATHER' },
          { label: '记下了', action: 'CLOSE' },
        ],
      },
    ];
  }
  return [
    {
      speaker: '大樟伯',
      text: '哟，是海鸥号。古樟说，今天会有个爱看风景的人经过这里。',
      emote: 'happy',
    },
    {
      speaker: '大樟伯',
      text: '车站的红色邮筒已经等很久啦。花海的小葵、雪山上的白羽、孤岛的灯叔……他们都有些小小心事，想托风送出去。',
      emote: 'think',
    },
    {
      speaker: '大樟伯',
      text: `你已经点亮了 ${completedCount(ctx)} 段风之邮差的旅程。去花海边找小葵吧，她的花篮里装着整个夏天。`,
      choices: [{ label: '去看看花海', action: 'CLOSE' }, bye],
    },
  ];
}

function aoiDialogue(ctx: DialogueContext): DialoguePage[] {
  if (ctx.activeDeliveryId === 'flower_mail') {
    return [
      {
        speaker: '小葵',
        text: '花篮还稳稳地绑在车顶呢。雪山上的白羽最喜欢这种带露水的野花了。',
        emote: 'wave',
      },
      {
        speaker: '小葵',
        text: '沿着花海下坡一路向北，盘山道会把你带到云顶。别把花晃散啦！',
        choices: [{ label: '这就出发', action: 'CLOSE' }, bye],
      },
    ];
  }
  if (done(ctx, 'flower_mail')) {
    return [
      {
        speaker: '小葵',
        text: '白羽收到花了吗？风车今天转得特别轻快，一定是在替你高兴。',
        emote: 'happy',
      },
      {
        speaker: '小葵',
        text: '从风车顶一路冲下花海，穿过那些彩色光环，会有很漂亮的风铃声。要不要去试试「花海速降」？',
        emote: 'love',
        choices: [{ label: '去花海下坡看看', action: 'CLOSE' }, bye],
      },
    ];
  }
  if (ctx.activeDeliveryId) {
    return [
      {
        speaker: '小葵',
        text: '你车上还有别的信要送呀？那就先去忙吧。花海会一直在这里，风也是。',
        emote: 'wave',
        choices: [bye],
      },
    ];
  }
  return [
    {
      speaker: '小葵',
      text: '欢迎来到风吹花海！你闻到了吗？今天的风里有蜂蜜和青草的味道。',
      emote: 'happy',
    },
    {
      speaker: '小葵',
      text: '这是我刚采的盛夏野花篮。白羽在白雪云顶观测星星，我想让他也看看山下的颜色。',
      emote: 'think',
    },
    {
      speaker: '小葵',
      text: '可以拜托你把它送到云顶的观雪台吗？车顶的行李架正好能放下。',
      choices: [
        { label: '接受委托：送花篮去雪山', action: 'ACCEPT_DELIVERY', payload: 'flower_mail' },
        { label: '先看看花海', action: 'CLOSE' },
      ],
    },
  ];
}

function namiDialogue(ctx: DialogueContext): DialoguePage[] {
  const lines: DialoguePage[] = [
    {
      speaker: '波叔',
      text: '嘘——浮漂刚动了一下。海鸥号的声音太响，鱼都躲到石拱下面去咯。',
      emote: 'happy',
    },
    {
      speaker: '波叔',
      text: '南岸浅海有一段半淹的铁轨，尽头立着「星潮驿」的旧站牌。天气好的时候，铁轨会一直亮到海中央。',
      emote: 'think',
    },
    {
      speaker: '波叔',
      text: '海峡的石拱门嘛，要趁着浪头跃过去才过瘾。别怕，海鸥号不是会飞一点吗？',
      emote: 'wave',
      choices: [{ label: '谢谢波叔', action: 'CLOSE' }, bye],
    },
  ];
  if (ctx.activeDeliveryId === 'snow_bell') {
    lines.splice(1, 0, {
      speaker: '波叔',
      text: '你车顶那盏暖灯笼不错。听说山顶的铜钟一响，整座雪山的雪都会轻轻抖一下。',
      emote: 'surprise',
    });
  }
  return lines;
}

function shiroDialogue(ctx: DialogueContext): DialoguePage[] {
  if (ctx.activeDeliveryId === 'flower_mail') {
    return [
      {
        speaker: '白羽',
        text: '山下的花……真的送到云顶来了。风把它们吹得像一小片会发光的晚霞。',
        emote: 'surprise',
      },
      {
        speaker: '白羽',
        text: '谢谢你。作为回礼，我想请你把一盏防风暖灯笼送去星潮孤岛。灯叔会在灯塔下等你。',
        choices: [
          { label: '交付盛夏野花篮', action: 'COMPLETE_DELIVERY', payload: 'flower_mail' },
          { label: '让我再准备一下', action: 'CLOSE' },
        ],
      },
    ];
  }
  if (ctx.activeDeliveryId === 'snow_bell') {
    const bell = ctx.bellRungForQuest2;
    return [
      {
        speaker: '白羽',
        text: bell
          ? '钟声已经顺着雪坡滚下去了。灯叔一定听见了。现在，把暖灯笼送到灯塔吧。'
          : '先别急着走。去观雪台中央敲响那口黄铜大钟——让灯叔知道，雪顶的祝福已经出发。',
        emote: bell ? 'happy' : 'think',
      },
      {
        speaker: '白羽',
        text: bell
          ? '从南岸冲进海峡，穿过海蚀拱门就能抵达星潮孤岛。灯笼里的光，会替你照路。'
          : '按 F 敲钟。钟声响起后，再来找我聊聊。',
        choices: [{ label: bell ? '出发去孤岛' : '去敲钟', action: 'CLOSE' }, bye],
      },
    ];
  }
  if (done(ctx, 'flower_mail') && !done(ctx, 'snow_bell') && !ctx.activeDeliveryId) {
    return [
      {
        speaker: '白羽',
        text: '花篮放在观测台旁边了。今晚的星星，好像比往常更近一点。',
        emote: 'love',
      },
      {
        speaker: '白羽',
        text: '我还有一盏防风暖灯笼，想送给星潮孤岛的灯叔。你愿意替我走这一趟吗？',
        emote: 'think',
        choices: [
          { label: '接受委托：雪顶钟声', action: 'ACCEPT_DELIVERY', payload: 'snow_bell' },
          { label: '先看看云海', action: 'CLOSE' },
        ],
      },
    ];
  }
  if (done(ctx, 'snow_bell')) {
    return [
      {
        speaker: '白羽',
        text: '盘山道上那些红白木桩，是我一根一根立起来的。雪夜里，它们会替车灯指路。',
        emote: 'happy',
      },
      {
        speaker: '白羽',
        text: '如果你想试试「雪山盘山拉力」，就从车站北口出发。别追时间，追风就好。',
        choices: [{ label: '看看云海', action: 'CLOSE' }, bye],
      },
    ];
  }
  return [
    {
      speaker: '白羽',
      text: '云顶的风很干净。站在这里，能看见整座风屿像一枚漂在海上的叶子。',
      emote: 'think',
    },
    {
      speaker: '白羽',
      text: ctx.shardCount > 5
        ? `你身上有 ${ctx.shardCount} 枚星屑的光。它们会在夜里，替你记住走过的路。`
        : '山下的花海、溪谷的水车、南岸的浅海铁轨……都值得停下车，好好看一眼。',
      choices: [{ label: '继续看云', action: 'CLOSE' }, bye],
    },
  ];
}

function tomoDialogue(ctx: DialogueContext): DialoguePage[] {
  if (ctx.activeDeliveryId === 'snow_bell') {
    if (!ctx.bellRungForQuest2) {
      return [
        {
          speaker: '灯叔',
          text: '哦？从雪山来的客人。你车顶的暖灯笼还亮着，可雪顶的钟声还没传到这里呢。',
          emote: 'think',
        },
        {
          speaker: '灯叔',
          text: '回去敲响山顶那口铜钟吧。钟声一响，海峡的浪都会慢半拍。',
          choices: [{ label: '这就回去敲钟', action: 'CLOSE' }, bye],
        },
      ];
    }
    return [
      {
        speaker: '灯叔',
        text: '听见了，听见了。那口钟的声音，穿过整片海峡落到灯塔上，像一场很轻的雪。',
        emote: 'happy',
      },
      {
        speaker: '灯叔',
        text: '暖灯笼就挂在这里吧。小柑，来跟远道而来的朋友打个招呼。',
        emote: 'love',
        choices: [
          { label: '交付防风暖灯笼', action: 'COMPLETE_DELIVERY', payload: 'snow_bell' },
          { label: '再听听海', action: 'CLOSE' },
        ],
      },
    ];
  }
  if (ctx.activeDeliveryId === 'sea_reply') {
    return [
      {
        speaker: '灯叔',
        text: '那封红蜡封的回信，要送回林间车站的红色邮筒，或者交给大樟伯。别让海风把它吹湿了。',
        emote: 'think',
      },
      {
        speaker: '灯叔',
        text: '小柑说，它会替你在灯塔上留一盏小灯。回程的路上，记得抬头看看。',
        choices: [{ label: '回车站送信', action: 'CLOSE' }, bye],
      },
    ];
  }
  if (done(ctx, 'snow_bell') && !done(ctx, 'sea_reply') && !ctx.activeDeliveryId) {
    return [
      {
        speaker: '灯叔',
        text: '暖灯笼挂起来以后，灯塔的夜好像没那么长了。谢谢你，年轻的邮差。',
        emote: 'happy',
      },
      {
        speaker: '灯叔',
        text: '我这里还有一封写给车站的旧信，封着红蜡。你愿意把它带回晴风林口吗？',
        emote: 'think',
        choices: [
          { label: '接受委托：跨海回信', action: 'ACCEPT_DELIVERY', payload: 'sea_reply' },
          { label: '先陪小柑坐一会儿', action: 'CLOSE' },
        ],
      },
    ];
  }
  if (done(ctx, 'sea_reply')) {
    return [
      {
        speaker: '灯叔',
        text: '信送到了。今晚灯塔的光，好像比平时多转了一圈。',
        emote: 'love',
      },
      {
        speaker: '灯叔',
        text: '从南岸码头冲进海峡，借着浪跃过石拱门，就是「海峡跃浪」的路线。小柑会给你加油的。',
        choices: [{ label: '去海峡看看', action: 'CLOSE' }, bye],
      },
    ];
  }
  return [
    {
      speaker: '灯叔',
      text: '灯塔已经亮了很久。以前只有海鸥陪我，现在多了小柑，还有偶尔路过的人。',
      emote: 'happy',
    },
    {
      speaker: '灯叔',
      text: '岛上的风比大陆更咸一点。你要是有空，就坐在堤岸上听听潮声再走。',
      choices: [{ label: '摸摸小柑', action: 'CLOSE' }, bye],
    },
  ];
}

// ------------------------------------------------------- v1.3 town residents

function mugiDialogue(ctx: DialogueContext): DialoguePage[] {
  const line =
    ctx.completedDeliveries.length > 0
      ? `风之邮差已经点亮了 ${completedCount(ctx)} 段旅程，小镇的烤箱也替你多预热了一会儿。`
      : '面包房的炉火天没亮就生起来了，第一炉小圆面包要配上花海磨坊的面粉才够香。';
  return [
    {
      speaker: '麦穗',
      text: '欢迎来到晴风小镇！你闻到了吗？这条路一拐进广场，先撞进鼻子里的总是麦香。',
      emote: 'happy',
    },
    {
      speaker: '麦穗',
      text: line,
      emote: 'think',
    },
    {
      speaker: '麦穗',
      text: '要是农庄里有新鲜的星露草莓或者萤火瓜，记得给面包房留一份。我可以把它们做成小镇最受欢迎的早晨。',
      choices: [{ label: '闻着香味逛逛小镇', action: 'CLOSE' }, bye],
    },
  ];
}

function guyuDialogue(ctx: DialogueContext): DialoguePage[] {
  return [
    {
      speaker: '谷雨',
      text: '轻一点脚步——钟楼里的齿轮正在对时。镇公所的钟面，是我爷爷那辈人亲手镶上去的。',
      emote: 'think',
    },
    {
      speaker: '谷雨',
      text:
        ctx.shardCount > 0
          ? `你收集了 ${ctx.shardCount} 枚晴风星屑？怪不得走进广场时，钟摆好像比平时快了一拍。`
          : '钟楼每天随着晨昏慢慢走。走到钟楼下面抬头看，分针会告诉你今天还剩多少风景。',
      emote: 'happy',
    },
    {
      speaker: '谷雨',
      text: '走到钟楼脚下按 F，就能敲响小镇的铜钟。钟声一响，广场上的居民都会停下手里的活儿朝你挥手。',
      choices: [{ label: '去钟楼试试敲钟', action: 'CLOSE' }, bye],
    },
  ];
}

function qingheDialogue(ctx: DialogueContext): DialoguePage[] {
  return [
    {
      speaker: '青禾',
      text: '欢迎光临风铃书店。门口的风铃是用海边的旧铜片做的，风一大，书页就会自己翻到有趣的那一页。',
      emote: 'happy',
    },
    {
      speaker: '青禾',
      text:
        ctx.postcardCount > 0
          ? `你已经拍下了 ${ctx.postcardCount} 张晴风明信片？我最喜欢收集这些——每张都像夹在书里的一个晴天。`
          : '书架上有一本《晴风列岛风物志》，写着古樟、风车、雪山和灯塔的故事。等你去过那些地方，再回来读会更有味道。',
      emote: 'think',
    },
    {
      speaker: '青禾',
      text: '要是农庄里开了海风向日葵或天空星铃花，可以带一束来书店。干花夹进书里，就像把那一阵风也留住了。',
      choices: [{ label: '翻翻门口的新书', action: 'CLOSE' }, bye],
    },
  ];
}

function doudouDialogue(ctx: DialogueContext): DialoguePage[] {
  const met = ctx.completedDeliveries.length + (ctx.bellRungForQuest2 ? 1 : 0);
  return [
    {
      speaker: '豆豆',
      text: '哇！是海鸥号！车斗里能装下好多信吧？我长大了也要像你一样，把风屿的问候送到每一户门口！',
      emote: 'wave',
    },
    {
      speaker: '豆豆',
      text:
        met > 0
          ? '我知道车站的大樟伯、花海的小葵、溪谷的波叔、雪山的白羽、孤岛的灯叔……现在小镇又多了麦穗姐、谷雨哥、青禾姐和我！'
          : '我还在跟车站的红邮筒学认路。大樟伯在车站，小葵在花海风车，波叔在溪谷石桥，白羽在雪山云顶，灯叔在孤岛灯塔。',
      emote: 'happy',
    },
    {
      speaker: '豆豆',
      text: '小镇广场的喷泉边最好认路啦！沿着拱门一直往里走，面包香在左边，钟楼在右手边，书店和茶屋就在南边。',
      choices: [{ label: '谢谢小邮差', action: 'CLOSE' }, bye],
    },
  ];
}
