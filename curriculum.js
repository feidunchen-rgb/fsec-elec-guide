export const ENTRY_LEVELS = [
  {
    id: 'zero',
    label: '从零开始',
    badge: '建议第 1 阶段起步',
    recommendedStageId: 'stage-1-c',
    summary: '没写过 C 或刚接触代码：先补变量/函数/数组/结构体/位运算，顺便用网页 C 沙箱练手感，不阻塞可直接进 STM32。'
  },
  {
    id: 'knows_c',
    label: '会 C',
    badge: '建议第 2 阶段起步',
    recommendedStageId: 'stage-2-stm32',
    summary: '已掌握 C 函数、数组、结构体和基本位操作：直接跳过阶段 1，选 HAL 或标准库一套上手 STM32 核心外设。'
  },
  {
    id: 'knows_stm32',
    label: '会 STM32',
    badge: '建议第 3 阶段起步',
    recommendedStageId: 'stage-3-can-dbc',
    summary: '会配置 GPIO/定时器/ADC+DMA/串口：直接从 CAN + DBC 协议解析切入，随后攻克 FreeRTOS VCU 与仪表日志联调。'
  }
];

export const SHARED_MOCK_DBC = {
  name: 'FSEC_Sim_Vehicle_Demo.dbc',
  disclaimer: '教学仿真虚构 DBC（仅用于网页交互解码与仪表/日志演练；所含示例数值来自团队学习路径 PPT，不代表现行比赛规则，不向任何真实硬件发帧）。',
  baudrateKbps: 500,
  messages: [
    {
      idHex: '0x201',
      idNum: 0x201,
      name: 'VCU_DashStatus',
      sender: 'VCU_Sim',
      dlc: 8,
      cycleMs: 20,
      timeoutMs: 200,
      signals: [
        {
          name: 'VehicleSpeed',
          label: '模拟车速',
          startByte: 0,
          lengthBits: 16,
          endian: 'intel',
          signed: false,
          scale: 0.1,
          offset: 0,
          unit: 'km/h',
          desc: 'Byte0~1 Intel 小端无符号，物理值 = raw × 0.1'
        },
        {
          name: 'BatterySOC',
          label: '模拟电池 SOC',
          startByte: 2,
          lengthBits: 8,
          endian: 'intel',
          signed: false,
          scale: 0.5,
          offset: 0,
          unit: '%',
          desc: 'Byte2 无符号，物理值 = raw × 0.5'
        },
        {
          name: 'VcuState',
          label: 'VCU 状态机',
          startByte: 3,
          lengthBits: 8,
          endian: 'intel',
          signed: false,
          scale: 1,
          offset: 0,
          unit: '',
          enumMap: { 0: 'INIT', 1: 'STANDBY', 2: 'READY', 3: 'RTD_ACTIVE', 4: 'FAULT_SHUTDOWN' },
          desc: 'Byte3 状态枚举：0=INIT, 1=STANDBY, 2=READY, 3=RTD_ACTIVE, 4=FAULT_SHUTDOWN'
        },
        {
          name: 'FaultMask',
          label: '模拟故障位掩码',
          startByte: 4,
          lengthBits: 8,
          endian: 'intel',
          signed: false,
          scale: 1,
          offset: 0,
          unit: 'bitmask',
          desc: 'Byte4 位标志：bit0=双踏板超差示例, bit1=踩刹车同时踩油门, bit2=报文超时, bit3=模拟限功激活'
        },
        {
          name: 'AliveCounter',
          label: '心跳计数',
          startByte: 5,
          lengthBits: 8,
          endian: 'intel',
          signed: false,
          scale: 1,
          offset: 0,
          unit: '',
          desc: 'Byte5 每帧 +1（0~255 循环），接收端用来判断节点是否掉线超时'
        }
      ]
    },
    {
      idHex: '0x202',
      idNum: 0x202,
      name: 'VCU_DriveCmd',
      sender: 'VCU_Sim',
      dlc: 8,
      cycleMs: 10,
      timeoutMs: 100,
      signals: [
        {
          name: 'PowerLimit_kW',
          label: '示例限功阈值',
          startByte: 0,
          lengthBits: 16,
          endian: 'motorola',
          signed: false,
          scale: 0.1,
          offset: 0,
          unit: 'kW',
          desc: 'Byte0~1 Motorola 大端示例（高字节在前）；PPT 演示值 78.0 kW 仅作示例'
        },
        {
          name: 'TorqueCmd_Nm',
          label: '模拟扭矩指令',
          startByte: 2,
          lengthBits: 16,
          endian: 'intel',
          signed: false,
          scale: 0.1,
          offset: -100,
          unit: 'N·m',
          desc: 'Byte2~3 Intel 小端带偏移，物理值 = raw × 0.1 - 100.0'
        },
        {
          name: 'ThrottlePct',
          label: '合成踏板开度',
          startByte: 4,
          lengthBits: 8,
          endian: 'intel',
          signed: false,
          scale: 0.5,
          offset: 0,
          unit: '%',
          desc: 'Byte4 物理值 = raw × 0.5%'
        },
        {
          name: 'BrakeActive',
          label: '刹车开关状态',
          startByte: 5,
          lengthBits: 8,
          endian: 'intel',
          signed: false,
          scale: 1,
          offset: 0,
          unit: '',
          desc: 'Byte5 bit0：0=松开，1=踩下'
        }
      ]
    }
  ]
};

export const MAIN_STAGES = [
  {
    id: 'stage-1-c',
    order: 1,
    shortName: '1. C 入门',
    title: '阶段 1：嵌入式 C 核心语法（可跳过）',
    suitableFor: '零基础或仅听说过 C 语言的新生；已会函数/数组/结构体/位运算可直接点「会 C」跳过。',
    mustWatch: '变量、if/for、函数、数组先过一遍；结构体和位运算只练基本读写。',
    skipGuide: '指针先会传地址和读写；动态内存、复杂指针、算法刷题用到再补。',
    difficulty: '♥ 入门',
    videoDuration: '约 32 分钟（翁恺 P7、P8、P39 入门片段）；函数、数组、结构体与位运算另补',
    learningEstimate: '学习时间估算：40~60 分钟（含网页 C 练习与阶段自检）',
    acceptance: '能改小段 C 程序：用函数处理数组，用结构体存数据，会置位/清位。',
    labType: 'c_sandbox',
    supportsLibSwitch: false,
    primaryResource: {
      id: 'res-c-wengkai',
      author: '翁恺',
      courseName: '浙江大学翁恺教你 C 语言程序设计！C 语言基础入门！',
      episode: 'P7 第一个 C 程序(11m) + P8 详解(7m) + P39 for循环(14m)',
      url: 'https://www.bilibili.com/video/BV1dr4y1n7vA/?p=7',
      bvid: 'BV1dr4y1n7vA',
      verified: true,
      durationNote: '已核推荐片段 32 分钟；跳过 P1~P6 装软件、P21~P23 PAT 刷题。'
    },
    alternatives: [
      {
        id: 'res-c-heima',
        author: '黑马程序员',
        courseName: '黑马程序员 C 语言零基础入门到精通全套视频教程',
        episode: 'P5 HelloWorld(9m) → P56 for循环(7m) → P83 函数(5m)；按需补 P95 数组 / P114 指针 / P139 结构体',
        url: 'https://www.bilibili.com/video/BV1Xa4y1k7LU/?p=5',
        bvid: 'BV1Xa4y1k7LU',
        verified: true,
        durationNote: '已核前 3 个推荐片段合计 21 分钟；其余章节按需跳看，整套不需刷完。'
      }
    ],
    selfCheck: {
      passScore: 3,
      questions: [
        {
          id: 's1-q1',
          type: 'single',
          prompt: '嵌入式里要把寄存器变量 uint8_t reg 的第 3 位（bit3，从 bit0 起算）置为 1 且不改动其他位，最标准的写法是？',
          options: ['reg = 3;', 'reg |= (1u << 3);', 'reg &= (1u << 3);', 'reg == (1u << 3);'],
          answerIndex: 1,
          whyCorrect: '1u << 3 只在第 3 位生成 1，配合按位或赋值 |= 可以只把 bit3 置 1 并保留其余 7 位原值。',
          commonMistake: '容易误写为 reg = 3（把整个变量覆盖成 0b11）或 &=（把其余位全部清零），或者漏掉赋值写成 == 判断。',
          knowledgePoint: '位运算置位掩码（对应：阶段 1 C 练习「案例 1：位运算置位与清零」）'
        },
        {
          id: 's1-q2',
          type: 'multiple',
          prompt: '（多选）在电控程序里，下面哪些做法属于阶段 1 重点要掌握的实用 C 基础？',
          options: [
            '用 struct 打包车速、SOC、故障码等同类相关字段',
            '用函数封装独立模块并用参数传递结构体',
            '必须先把 165 集全栈刷完再学 STM32',
            '用 &= ~(1u << n) 清零指定标志位'
          ],
          answerIndices: [0, 1, 3],
          whyCorrect: '电控 C 核心就是结构体打包状态、函数传参封装以及掩码置位/清零；不要求先刷完 165 集才摸 STM32。',
          commonMistake: '常见误区是漏选清零写法，或误以为必须把全部视频看完才能进下一阶段。',
          knowledgePoint: '结构体、函数与位清零（对应：黑马 C P83 函数 / P139 结构体 / 阶段 1 案例 1~2）'
        },
        {
          id: 's1-q3',
          type: 'fill',
          prompt: '（固定答案）若 uint8_t flag = 0x05;（二进制 0000 0101），执行 flag |= (1u << 3); 后，flag 的十六进制值是？（填如 0x0D）',
          placeholder: '输入十六进制值，如 0x0D',
          acceptedAnswers: ['0x0d', '0d'],
          whyCorrect: '1u << 3 等于 0x08（0000 1000），与 0x05（0000 0101）按位或得到 0000 1101，即 0x0D。',
          commonMistake: '常见错因是把 bit3 误算成第 2 位（1<<2=0x04），或者十进制 13 忘了转换成十六进制 D。',
          knowledgePoint: '二进制与十六进制按位或换算（对应：阶段 1 案例 1 位运算掩码）'
        }
      ],
      nextOnPass: '阶段 1 自检通过！下一步进入阶段 2：选 HAL 或标准库一套掌握 STM32（GPIO / 定时器 / ADC+DMA / 串口）。',
      nextOnFail: '先把错题对应的位运算或结构体例程在下方 C 练习跑通，再重新提交一次本阶段自检。'
    }
  },
  {
    id: 'stage-2-stm32',
    order: 2,
    shortName: '2. STM32',
    title: '阶段 2：STM32 核心外设（HAL / 标准库二选一）',
    suitableFor: '刚过 C 基础、或已会 C 准备摸 STM32 开发板的同学（按 PPT 第 1~3 周合并为库函数二选一）。',
    mustWatch: 'HAL / 标准库选一套。先会下载、GPIO、串口打印，再练 TIM/PWM 和 ADC。',
    skipGuide: 'DMA 等需要连续采样再加；先不学另一套库、复杂 OLED、I²C 或 SPI。',
    difficulty: '♥♥ 需 C 基础',
    videoDuration: 'HAL 已核 48 分钟（环境 11m + GPIO 11m + 串口 15m + 定时 11m；ADC+DMA 待核）；标准库已核 P5(35m) + P25(32m) = 67 分钟（其余分集待核）',
    learningEstimate: '动手可分几次：先点灯和串口，再做 PWM 与 ADC。',
    acceptance: '能点灯、改 PWM 占空比，并通过串口看到周期采样的 ADC 值。',
    labType: 'stm32_checklist',
    supportsLibSwitch: true,
    primaryByLib: {
      hal: {
        id: 'res-stm32-hal-sheep',
        author: '铁头山羊',
        courseName: '铁头山羊 STM32 HAL 库入门教程（环境 + GPIO + 串口 + 定时器合集）',
        episode: '环境安装(BV1w7421f7ZJ, 11m) → GPIO(BV1Sy41187Rt, 11m) → 串口(BV1aw4m1S7YV, 15m) → 定时器(BV1tz421z7JD, 11m)；ADC+DMA 具体分集待核',
        url: 'https://www.bilibili.com/video/BV1w7421f7ZJ/',
        bvid: 'BV1w7421f7ZJ',
        verified: true,
        durationNote: '已核 4 节合计 48 分钟（11m+11m+15m+11m）；ADC+DMA 具体分集待核。'
      },
      stdlib: {
        id: 'res-stm32-jiangxie',
        author: '江协科技',
        courseName: 'STM32 入门教程-2023 版（标准库）',
        episode: 'P5 GPIO 输出(35m) → 定时器 TIM(分集待核) → ADC+DMA(分集待核) → P25 USART 串口协议(32m)',
        url: 'https://www.bilibili.com/video/BV1th411z7sn/?p=5',
        bvid: 'BV1th411z7sn',
        verified: true,
        durationNote: '已核 P5(35m) 与 P25(32m) 共 67 分钟；其余外设分集时长待核。'
      }
    },
    alternativesByLib: {
      hal: [
        {
          id: 'res-stm32-zd-hal',
          author: '正点原子官方',
          courseName: '【正点原子】手把手教你学 STM32 HAL 库开发全集',
          episode: '按需查阅 GPIO(P50) / 串口(P73) / ADC+DMA 章节',
          url: 'https://www.bilibili.com/video/BV1bv4y1R7dp/?p=50',
          bvid: 'BV1bv4y1R7dp',
          verified: true,
          durationNote: '适合对照 CubeMX 参数与 ADC+DMA 章节查漏。'
        },
        {
          id: 'res-stm32-keysking',
          author: 'keysking',
          courseName: '【keysking】第 0 集 超易懂的 STM32 教程（CubeMX 直观入门）',
          episode: '直观理解 CubeMX 图形化配置思路（卡点补充）',
          url: 'https://www.bilibili.com/video/BV12v4y1y7uV/',
          bvid: 'BV12v4y1y7uV',
          verified: true,
          durationNote: '适合刚开始用 CubeMX 时快速建立直观概念。'
        },
        {
          id: 'res-stm32-jiangxie-ref',
          author: '江协科技（备选标准库）',
          courseName: 'STM32 入门教程-2023 版（若后续车队旧工程用标准库再切看）',
          episode: '切换右侧「标准库」选项可作为主推查看，无需重复全刷',
          url: 'https://www.bilibili.com/video/BV1th411z7sn/?p=5',
          bvid: 'BV1th411z7sn',
          verified: true,
          durationNote: '二选一即可。'
        }
      ],
      stdlib: [
        {
          id: 'res-stm32-hal-ref',
          author: '铁头山羊（备选 HAL）',
          courseName: 'STM32 HAL 库环境与外设入门（CubeMX 路径）',
          episode: '实车 F407 常用 CubeMX + HAL，学完标准库核心概念后仅补 API 差异即可',
          url: 'https://www.bilibili.com/video/BV1w7421f7ZJ/',
          bvid: 'BV1w7421f7ZJ',
          verified: true,
          durationNote: '不建议两套从头刷两遍。'
        }
      ]
    },
    selfCheck: {
      passScore: 3,
      questions: [
        {
          id: 's2-q1',
          type: 'single',
          prompt: 'FSEC 踏板传感器的电压连续变化且需要周期读取，最合理的硬件外设组合是？',
          options: ['只用普通 GPIO 数字输入读高低电平', 'ADC（模数转换）配合 DMA 自动搬运 + 定时器周期节拍', '只用蜂鸣器引脚', '只靠延时死循环不读模拟量'],
          answerIndex: 1,
          whyCorrect: '踏板电压是连续模拟量，需要 ADC 采集；DMA 自动把采样值搬运到内存数组免去 CPU 频繁中断，定时器提供精准周期节拍。',
          commonMistake: '容易混淆数字 GPIO 输入（只能读 0/1）与模拟 ADC 输入，或忽略定时器节拍直接死循环采样。',
          knowledgePoint: 'ADC + DMA 与定时器采样节拍（对应：阶段 2 出口对照台 / HAL 定时器与 ADC+DMA）'
        },
        {
          id: 's2-q2',
          type: 'single',
          prompt: '按「库函数二选一，点到为止」原则，已经用标准库跑通 GPIO、定时器、ADC+DMA 和串口后，遇到实车 CubeMX/HAL 工程应该？',
          options: ['把 HAL 全套 100 多集从零重新看一遍', '保留外设原理概念，只查对应 HAL API 与 CubeMX 配置差异即可', '放弃串口和定时器重学 C 语言', '把所有代码删掉重写'],
          answerIndex: 1,
          whyCorrect: '时钟树、定时器预分频、ADC 通道和串口波特率原理在不同库之间完全一致，切库只需查接口名称和初始化步骤差异。',
          commonMistake: '新手常因换库而从零重刷全套视频，浪费大量时间在已经懂了的外设概念上。',
          knowledgePoint: 'HAL 与标准库二选一切换原则（对应：阶段 2「可跳过」说明）'
        },
        {
          id: 's2-q3',
          type: 'multiple',
          prompt: '（多选）串口调试助手收不到数字或全是乱码，优先排查哪几项？',
          options: [
            '单片机与串口助手两端的波特率设置是否一致',
            'TX 与 RX 是否交叉接线，且双方已共地（GND）',
            '把数组长度改到 1000 以上',
            '串口助手选择的 COM 口和校验位/停止位是否匹配'
          ],
          answerIndices: [0, 1, 3],
          whyCorrect: '波特率不一致、TX-RX 未交叉或漏接 GND、COM 口或校验位不匹配，是串口乱码与无输出最直接的原因。',
          commonMistake: '常把软件变量长度当成乱码原因，或忘了接两块板/USB转串口之间的 GND。',
          knowledgePoint: 'USART 串口参数与硬件接线排查（对应：铁头山羊 UART BV1aw4m1S7YV / 江协 P25）'
        }
      ],
      nextOnPass: '阶段 2 自检通过！你已具备单片机外设能力，下一步进入阶段 3：CAN 总线原理 + 网页交互 DBC 帧解包练习。',
      nextOnFail: '建议对照开发板实测一次「电位器 → ADC/DMA → 串口打印」，理清错题后再复测一次。'
    }
  },
  {
    id: 'stage-3-can-dbc',
    order: 3,
    shortName: '3. CAN + DBC',
    title: '阶段 3：CAN 通信 + DBC 协议解析（无硬件可练）',
    suitableFor: '已完成 STM32 外设基础、或直接选择「会 STM32」入口的电控新人。',
    mustWatch: '先学 CAN 接线、帧 ID、仲裁，再练用 DBC 读字节序和缩放。',
    skipGuide: '真机双板、过滤器细节和 DBC 转 Simulink，联调用到再补。',
    difficulty: '♥♥ 需 STM32 基础',
    videoDuration: '106 分钟（已核江协 CAN P2 帧格式 45m + P8 环回实操 61m；DBC 专题直达链接待补）',
    learningEstimate: '学习时间估算：1.5~2 小时（含网页 DBC 虚构帧交互练习与自检）',
    acceptance: '能把一条模拟帧解成物理值，并判断报文有没有超时。',
    labType: 'can_dbc_lab',
    supportsLibSwitch: false,
    primaryResource: {
      id: 'res-can-jiangxie',
      author: '江协科技',
      courseName: 'CAN 总线入门教程-全面细致 面包板教学 多机通信',
      episode: 'P2 CAN 物理层与帧格式(45m) → P8 环回与双机通信(61m)；DBC 解析专题见下方「待补」与本页实验台',
      url: 'https://www.bilibili.com/video/BV1vu4m1F7Gt/?p=2',
      bvid: 'BV1vu4m1F7Gt',
      verified: true,
      durationNote: '已核 P2(45m) + P8(61m)；原 PPT 提及的“汽车电子 CAN DBC 专题”无核实直达链接，已标记待补。'
    },
    alternatives: [
      {
        id: 'res-can-zd',
        author: '正点原子官方',
        courseName: '手把手教你入门 STM32 CAN 总线的学习',
        episode: 'HAL 库 STM32 CAN 过滤器与收发对照（P1 入门 / P7 HAL 实操）',
        url: 'https://www.bilibili.com/video/BV1G54y1M785/?p=1',
        bvid: 'BV1G54y1M785',
        verified: true,
        durationNote: '若平时用 HAL 库配 CAN 过滤器可重点看 P7。'
      },
      {
        id: 'res-can-dbc-pending',
        author: 'CS Selectronics',
        courseName: 'DBC 信号与 Intel/Motorola 字节序',
        episode: '配合本页虚构帧练习，阅读 DBC 信号定义和大小端示例。',
        url: 'https://www.csselectronics.com/pages/can-dbc-file-database-intro',
        linkLabel: '打开 DBC 图文（英文）',
        bvid: null,
        verified: true,
        durationNote: '图文资料，不是原 PPT 所指的视频；按需阅读。'
      },
      {
        id: "res-can-dbc-simulink",
        author: "Auto_汽车电子电控开发",
        courseName: "睿创智能科技：DBC 转 Simulink 模型小工具",
        episode: "已会读 DBC 再看模型生成流程，不替代字节序入门。",
        url: "https://www.bilibili.com/video/BV1LXrPYEEwG/",
        bvid: "BV1LXrPYEEwG",
        verified: true,
        durationNote: "7 分 34 秒；进阶选看，本站练习不依赖 Simulink。",
      }
    ],
    selfCheck: {
      passScore: 3,
      questions: [
        {
          id: 's3-q1',
          type: 'fill',
          prompt: '（固定答案）信号 VehicleSpeed 采用 Intel（小端）16 位无符号、Scale=0.1、Offset=0。若 Byte0=0xC2、Byte1=0x01，真实车速是多少 km/h？（填数字如 45 或 45.0）',
          placeholder: '仅填数值，如 45.0',
          acceptedAnswers: ['45', '45.0'],
          whyCorrect: 'Intel 小端低字节在低索引 Byte0：raw = (0x01 << 8) | 0xC2 = 0x01C2 = 450；乘以 Scale 0.1 得 45.0 km/h。',
          commonMistake: '常见错因是按 Motorola 大端把高位当成 0xC2（算成 0xC201=49665），或忘了乘以 Scale 0.1。',
          knowledgePoint: 'DBC Intel 小端解包与 Scale 换算（对应：阶段 3 CAN+DBC 实验台预设 0x201）'
        },
        {
          id: 's3-q2',
          type: 'single',
          prompt: '为什么接收方解析报文时，除了看 CAN ID 和数据字节，还要做 Timeout（超时判定）？',
          options: ['为了让波特率变快', '当发送节点掉线或总线断开时，避免系统一直拿着过期的“旧正常值”继续驱动车辆', '因为 CAN 一帧只能发 1 个字节', '不做超时 CAN 物理层不通'],
          answerIndex: 1,
          whyCorrect: '超时判定（如超过 200ms 未收到新帧或 AliveCounter 停滞）能及时发现断线/死机节点，防止误用过期油门或状态值。',
          commonMistake: '新手写接收回调时往往只把数据存进全局变量，忽略断线后该变量永远停留在最后一帧数值的风险。',
          knowledgePoint: 'CAN 报文超时与心跳监测（对应：阶段 3 实验台超时滑块与 DBC 超时列）'
        },
        {
          id: 's3-q3',
          type: 'single',
          prompt: '在高速 500kbps CAN 总线两端的桌面联调中，通常需要在总线首尾各接多少阻值的终端电阻？',
          options: ['0Ω 短接', '各接 1 个 120Ω 终端电阻（并联等效约 60Ω）', '各接 1MΩ 电阻', '完全不能接电阻'],
          answerIndex: 1,
          whyCorrect: '高速 CAN 双绞线特征阻抗约 120Ω，首尾各并一个 120Ω 电阻用于阻抗匹配、消除反射并帮助隐性电平快速恢复。',
          commonMistake: '容易忘接终端电阻导致波形振铃通信丢帧，或误接 3 个以上 120Ω 电阻导致总线负载过重。',
          knowledgePoint: 'CAN 物理层差分电平与 120Ω 终端电阻（对应：江协 CAN BV1vu4m1F7Gt P2）'
        }
      ],
      nextOnPass: '阶段 3 自检通过！已吃透同一份 DBC 的编码/解包规矩，下一步进入阶段 4：FreeRTOS 多任务与 VCU 控制逻辑模拟。',
      nextOnFail: '请回到阶段 3 网页实验台分别切换 Intel 小端 / Motorola 大端 / 超时模拟试算一遍，再重做错题。'
    }
  },
  {
    id: 'stage-4-vcu',
    order: 4,
    shortName: '4. FreeRTOS + VCU',
    title: '阶段 4：FreeRTOS 与 VCU 控制职责模拟',
    suitableFor: '已完成 CAN + DBC 理解，准备理解整车控制器（VCU）多任务与安全状态机的新人。',
    mustWatch: '先学任务周期、阻塞和队列；再看模拟 VCU 的踏板校验、RTD 和故障状态。',
    skipGuide: 'RTOS 内核源码、复杂工程移植、实车联调放后面；站内模型不是赛事规则。',
    difficulty: '♥♥♥ 进阶核心',
    videoDuration: '44 分钟（已核铁头山羊 P16 36m + P19 8m；队列 P39 23m；FSEC 电控概览见补充）',
    learningEstimate: '学习时间估算：1.5~2.5 小时（含模拟 VCU 实验台完整演练）',
    acceptance: '能解释任务怎样互不阻塞，并在模拟台复现一次故障转移。',
    labType: 'vcu_sim_lab',
    supportsLibSwitch: false,
    primaryResource: {
      id: 'res-rtos-sheep',
      author: '铁头山羊',
      courseName: '[铁头山羊] FreeRTOS 教程 基于 HAL 库',
      episode: 'P16 创建任务(36m) → P19 vTaskDelay 任务延时(8m) → P39 队列通信(23m)；FSEC 电控概览见补充',
      url: 'https://www.bilibili.com/video/BV1KSLc6XEEt/?p=16',
      bvid: 'BV1KSLc6XEEt',
      verified: true,
      durationNote: '已核 P16+P19=44m（含队列 P39 共 67m）；标准库同学同样只需学调度与队列概念，不必重学 HAL 外设。'
    },
    alternatives: [
      {
        id: 'res-rtos-weidongshan',
        author: '韦东山',
        courseName: 'FreeRTOS 入门与工程实践（专题原理查阅）',
        episode: 'P9 第 1 个多任务程序(13m) + P32 队列本质(17m)',
        url: 'https://www.bilibili.com/video/BV1Jw411i7Fz/?p=9',
        bvid: 'BV1Jw411i7Fz',
        verified: true,
        durationNote: '已核 P9+P32 共 30 分钟。'
      },
      {
        id: "res-vcu-pending",
        author: "Fangio-Alonso",
        courseName: "《FSEC 电控从入门到入土》 方程式赛车入门F1",
        episode: "先看整车电控概览，再做本站 VCU 模拟实验。",
        url: "https://www.bilibili.com/video/BV1Rm4y1Z7Sv/",
        bvid: "BV1Rm4y1Z7Sv",
        verified: true,
        durationNote: "55 分 18 秒；建议先看 15 分钟，按需继续。视频不作赛事规则依据。",
      }
    ],
    selfCheck: {
      passScore: 3,
      questions: [
        {
          id: 's4-q1',
          type: 'single',
          prompt: '在 FreeRTOS 中，如果 VCU 的 10ms 采样任务内部误用了阻塞死等 HAL_Delay(50)，会带来什么主要问题？',
          options: ['让 ADC 精度提高 10 倍', '浪费任务时间片并可能卡住自身周期，无法像 vTaskDelay 那样主动让出 CPU 给其他就绪任务', '自动打开 RTD 蜂鸣器', '把波特率改成 1Mbps'],
          answerIndex: 1,
          whyCorrect: 'vTaskDelay / vTaskDelayUntil 会将当前任务挂入阻塞态并触发调度器切换；HAL_Delay 则是纯空转死等，白白耗尽 CPU 时间片。',
          commonMistake: '刚从裸机转 FreeRTOS 时容易习惯性调用 HAL_Delay()，导致低优先级任务饿死或周期漂移。',
          knowledgePoint: 'FreeRTOS 阻塞延时与任务调度（对应：铁头山羊 FreeRTOS BV1KSLc6XEEt P19）'
        },
        {
          id: 's4-q2',
          type: 'single',
          prompt: '（基于原 PPT 教学示例）关于软件 VCU 的限功（示例 78kW/480A）和双踏板校验，与整车独立硬件安全回路的关系是？',
          options: ['只要软件写了限功和故障判断，就可以拆掉硬件急停/BSPD 等安全回路', '软件状态机用于正常控制、告警和主动降额/切零；独立硬件安全回路不可由软件替代', '两者只能选一个装在车上', '软件故障不需要切到安全状态'],
          answerIndex: 1,
          whyCorrect: '软件受限于芯片复位、跑飞或通信延时，只能负责控制层逻辑与保护，必须由独立硬件安全回路提供底线关断保障。',
          commonMistake: '误以为软件实现了双踏板校验和限功就能代替硬件安全回路，或把 PPT 教学示例数值当成唯一固定赛规。',
          knowledgePoint: '软件保护边界与独立硬件安全回路（对应：阶段 4 实验台安全边界声明）'
        },
        {
          id: 's4-q3',
          type: 'multiple',
          prompt: '（多选）在模拟 VCU 实验台进入驾驶激活（RTD_ACTIVE）前，需要同时满足哪些安全前提？',
          options: [
            '踩下刹车信号（Brake 有效）',
            '油门踏板处于回零/安全低位（不带油门启动）',
            '当前无双踏板超差或 CAN 超时等故障状态',
            '先把功率上限调成 0 kW 再直接轰油门'
          ],
          answerIndices: [0, 1, 2],
          whyCorrect: '只有同时满足刹车踩下、油门归零且无故障，按下 RTD 才允许进入可驱动状态，防止带油门误触发窜车。',
          commonMistake: '经常漏掉「油门归零」或「无活跃故障」条件，直接按 RTD 被互锁拦截。',
          knowledgePoint: 'RTD 启动互锁条件与状态机（对应：阶段 4 VCU 模拟实验台实操）'
        }
      ],
      nextOnPass: '阶段 4 自检通过！注意你的模拟 VCU 已经能实时产出 0x201 / 0x202 模拟 CAN 帧，下一步直接用阶段 5 仪表解析它！',
      nextOnFail: '建议在阶段 4 模拟实验台分别触发一次「双踏板超差示例」和「RTD 启动」，观察状态机变化后重做自检。'
    }
  },
  {
    id: 'stage-5-dash-log',
    order: 5,
    shortName: '5. 仪表 + 采集',
    title: '阶段 5：方向盘仪表、数据采集与协议协同（含 Git 旁注）',
    suitableFor: '已完成阶段 3~4、理解同一份 DBC 如何串起 VCU / 仪表 / 采集端的同学。',
    mustWatch: '让仪表和日志用同一份 DBC，先跑通显示与日志导出。',
    skipGuide: '串口屏动画、实体屏调试及高级 Git 用到再补；多人改协议再看协作旁注。',
    difficulty: '♥♥ 综合联调',
    videoDuration: '串口屏 2 分 46 秒；Git 29 分 40 秒（协作前选看）',
    learningEstimate: '学习时间估算：1 小时（用本页同一模拟 DBC 完成仪表解码、日志查看与自检）',
    acceptance: '能从同一条模拟帧读出车速、SOC、故障，再导出一条 CSV 日志。',
    labType: 'dash_log_lab',
    supportsLibSwitch: false,
    primaryResource: {
      id: "res-dash-pending",
      author: "淘晶驰串口屏",
      courseName: "串口屏如何与 STM32 单片机连接",
      episode: "先看串口屏连接，再做本站的仪表与日志联调。",
      url: "https://www.bilibili.com/video/BV168411Z7Nd/",
      bvid: "BV168411Z7Nd",
      verified: true,
      durationNote: "2 分 46 秒；建议留 5 分钟看视频并核对串口连接。",
    },
    alternatives: [
      {
        id: 'res-dash-uart-ref',
        author: '已有已核串口基础（阶段 2）',
        courseName: 'HAL 串口（BV1aw4m1S7YV） / 江协标准库串口文本数据包（BV1th411z7sn/?p=29）',
        episode: '单片机往串口屏发刷新指令本质仍是 UART 串口通信',
        url: 'https://www.bilibili.com/video/BV1th411z7sn/?p=29',
        bvid: 'BV1th411z7sn',
        verified: true,
        durationNote: '已核 P29 约 26 分钟。'
      }
    ],
    gitSidecar: {
      title: '协作实操旁注：Git 防覆盖 + 全组共用同一份 DBC',
      url: 'https://www.bilibili.com/video/BV1pX4y1S7Dq/',
      statusLabel: '打开 B 站 Git 入门教程 · 选学',
      durationNote: '《30分钟弄懂所有工作Git必备操作 / Git 入门教程》｜高低肩真的难受｜29 分 40 秒；第一次联调前按需看提交、拉取和冲突处理。',
      checklist: [
        'VCU、仪表、数据采集、上位机全组维护唯一一份整车 .dbc 与对应的 can_protocol.h 头文件',
        '修改某个 CAN ID 或信号 Scale/字节序前，先 git pull 同步最新协议分支再提交，防止把队友代码覆盖',
        '每次联调日志建议同时保存当时对应的 .dbc 版本号或 Git commit 短哈希，避免“老日志按新协议解歪”'
      ]
    },
    selfCheck: {
      passScore: 3,
      questions: [
        {
          id: 's5-q1',
          type: 'single',
          prompt: '为什么 VCU、方向盘仪表和数据采集记录仪必须共用同一份 DBC 协议表？',
          options: ['为了让文件体积变大', '保证所有节点对同一个 CAN ID、起止位、大小端和 Scale/Offset 的解释完全一致，防止解出错误车速或漏报故障', '串口屏只能打开 .dbc 后缀文件', '不需要共用，各写各的更好'],
          answerIndex: 1,
          whyCorrect: '发送端打包与仪表/采集端解包共享同一份 DBC，才能确保字节序、比例系数和故障位含义完全一致。',
          commonMistake: '联调时一方改了信号位或缩放比例却没通知仪表组，导致车速差 10 倍或故障灯错位。',
          knowledgePoint: '全车同源 DBC 协议一致性（对应：阶段 5 联调面板与共用 DBC 表）'
        },
        {
          id: 's5-q2',
          type: 'single',
          prompt: '跑完一圈记录完仿真/测试 CAN 日志后，排查“第 12 秒为什么突然触发故障并降功率”最科学的顺序是？',
          options: ['直接把线全拔了重焊', '先按时间戳定位到触发故障前后几百毫秒的原始 CAN 帧与 VCU 状态切换日志，再查当时踏板与故障掩码', '只看平均车速不看故障位', '删掉日志重启电脑'],
          answerIndex: 1,
          whyCorrect: '带时间戳的原始帧与状态日志可以精确回溯“先出现哪个输入异常，再触发哪个故障位和状态跳转”。',
          commonMistake: '只凭现场体感猜测故障原因，或只看平均值而不查跳变时刻前后数百毫秒的报文序列。',
          knowledgePoint: 'CAN 数据采集与按时间戳故障回溯（对应：阶段 5 仿真日志表与 CSV 导出）'
        },
        {
          id: 's5-q3',
          type: 'single',
          prompt: '第一次和队友并行开发 VCU 与仪表代码时，把 Git 放在协作旁的主要目的是？',
          options: ['必须学完 Git 底层原理才能写 C 代码', '同步整车 DBC/头文件修改并保留提交记录，改协议时不把队友改好的模块直接覆盖丢失', '用 Git 替代 CAN 收发器', '把所有密码和私人文件传到公开仓库'],
          answerIndex: 1,
          whyCorrect: '用 Git 拉取、提交和留存协议版本号，能在多人联调改 DBC/代码时不互相覆盖成果，并能对照日志版本。',
          commonMistake: '联调时直接用 U 盘拷覆盖整个工程文件夹，把队友刚调通的逻辑覆盖掉。',
          knowledgePoint: 'Git 协同防覆盖与协议版本同步（对应：阶段 5「Git 协作实操旁注」）'
        }
      ],
      nextOnPass: '恭喜！FSEC 电控主线 5 个阶段全部自检通过。现在可点击「导出学习短报告」发给带教者，按需选择下方选修专题深化！',
      nextOnFail: '试着先在阶段 4 模拟 VCU 产生几条动作（正常驾驶 → 故障），再到阶段 5 查看仪表与日志解码后重交自检。'
    }
  }
];

export const ELECTIVES = [
  {
    id: 'elec-motor',
    category: '建议 CAN 后选看 · 电机驱动与 FOC',
    timingHint: '建议时机：阶段 3（CAN + DBC）之后选看；用于理解成品电机控制器原理，不作为电控主线通关条件。',
    items: [
      {
        title: '手把手教你驱动永磁同步电机（理解控制器扭矩环与旋变零位）',
        author: '慧驱动（原 PPT 推荐）',
        url: 'https://www.bilibili.com/video/BV1Cz411e7ei',
        verified: true,
        durationNote: '视频时长待核；看前几讲理解控制器内部机制即可，点到为止。'
      },
      {
        title: 'FOC 视频教程（22 集） / 正点原子 STM32 电机应用控制',
        author: '慧驱动 / 正点原子官方',
        url: 'https://www.bilibili.com/video/BV1J5411c7Jv/?p=1',
        altUrl: 'https://www.bilibili.com/video/BV1hv4y1g7s3/?p=5',
        verified: true,
        durationNote: '进阶选修：PWM/编码器/FOC，非 VCU 必刷前置。'
      }
    ]
  },
  {
    id: 'elec-pcb',
    category: '可与 STM32 并行选看 · 硬件电路与 PCB',
    timingHint: '建议时机：阶段 2（STM32）之后按组内分工并行；用于画测试载板或看懂原理图。',
    items: [
      {
        title: '硬件工程师入门教程（阻容 / MOS / 电源保护基础）',
        author: '电子 online',
        url: 'https://www.bilibili.com/video/BV1gHSyY3E6q/?p=2',
        verified: true,
        durationNote: '已核 P2 约 16 分钟。'
      },
      {
        title: '零基础入门 PCB 设计 - 嘉立创 EDA 专业版（基础篇）',
        author: 'Expert 电子实验室',
        url: 'https://www.bilibili.com/video/BV1At421h7Ui/?p=12',
        verified: true,
        durationNote: '视频时长约 30 分钟（跟做小板估算 40 分钟）。'
      }
    ]
  },
  {
    id: 'elec-other',
    category: '跨方向拓展（视觉 / Simulink / CAD / 小车·平衡车，非电控主线必学）',
    timingHint: '仅供兴趣或跨组了解；不纳入电控主线进度与通关条件。',
    items: [
      {
        title: 'Python 选看基础 & OpenCV 图像处理',
        author: 'Python_子木 / 唐宇迪的AI入门课',
        url: 'https://www.bilibili.com/video/BV1wD4y1o7AS/?p=1',
        altUrl: 'https://www.bilibili.com/video/BV14A411C7ZE/?p=4',
        verified: true,
        durationNote: '视觉方向入门，非电控主线要求。'
      },
      {
        title: 'MATLAB / Simulink 建模与仿真',
        author: '硬件光阴',
        url: 'https://www.bilibili.com/video/BV1L7411a7uL/?p=1',
        verified: true,
        durationNote: '控制仿真工具拓展，视频时长待核。'
      },
      {
        title: 'SOLIDWORKS 机械建模 / CAD2020 二维基础',
        author: '阿奇设计分享 / 大梦空间_',
        url: 'https://www.bilibili.com/video/BV1iw411Z7HZ/',
        altUrl: 'https://www.bilibili.com/video/BV1Hx411f772/?p=1',
        verified: true,
        durationNote: '机械结构配合查图参考。'
      },
      {
        title: 'STM32 智能小车 V1.5（可选练手项目） & 平衡车课程入口',
        author: 'B 站实战项目入口',
        url: 'https://www.bilibili.com/video/BV1SY411L7rJ/',
        altUrl: 'https://www.bilibili.com/video/BV1YMqzYhExN/',
        verified: true,
        durationNote: '平衡车链接仅作课程入口与开箱参考，不以单集时长当项目工时。'
      }
    ]
  }
];

// Recommended watch time, difficulty, fit score (out of 5), and reason.
export const VIDEO_RECOMMENDATIONS = {
  "BV1dr4y1n7vA": [
    "推荐片段约 32 分钟",
    "入门",
    5,
    "首推给零基础，按顺序理解程序、变量和循环。"
  ],
  "BV1Xa4y1k7LU": [
    "推荐片段约 21 分钟",
    "入门",
    4,
    "适合想快速跟练的人；函数、数组可单独补。"
  ],
  "BV1w7421f7ZJ": [
    "已选 4 节约 48 分钟",
    "入门",
    5,
    "HAL 路线首选，先配环境，再上板练外设。"
  ],
  "BV1th411z7sn": [
    "已核两节约 67 分钟",
    "基础",
    5,
    "适合标准库路线；练 GPIO 和串口，不必重复学 HAL。"
  ],
  "BV12v4y1y7uV": [
    "先留 10 分钟（片长待核）",
    "入门",
    4,
    "CubeMX 看不懂时先看这集，建立配置直觉。"
  ],
  "BV1bv4y1R7dp": [
    "一次查 1 节（片长待核）",
    "基础",
    3,
    "课长，适合按外设查 CubeMX 和 ADC+DMA 配置。"
  ],
  "BV1vu4m1F7Gt": [
    "推荐两节约 106 分钟",
    "基础",
    5,
    "先懂 CAN 接线和帧，再看环回及收发。"
  ],
  "BV1G54y1M785": [
    "先留 20 分钟（片长待核）",
    "基础",
    4,
    "适合用 HAL 的同学，重点查过滤和收发。"
  ],
  "BV1LXrPYEEwG": [
    "7 分 34 秒",
    "进阶",
    3,
    "已会读 DBC、需要生成 Simulink 模型再看。"
  ],
  "BV1KSLc6XEEt": [
    "推荐三节约 67 分钟",
    "基础",
    5,
    "适合第一次用 FreeRTOS，按任务、延时、队列跟练。"
  ],
  "BV1Jw411i7Fz": [
    "推荐两节约 30 分钟",
    "基础",
    4,
    "已会建任务，想弄懂队列原理时补看。"
  ],
  "BV1Rm4y1Z7Sv": [
    "55 分 18 秒｜先看 15 分钟",
    "基础",
    4,
    "进队前看整车电控分工；不作为规则依据。"
  ],
  "BV168411Z7Nd": [
    "2 分 46 秒",
    "入门",
    5,
    "仪表联调前快速核对 STM32 和串口屏接线。"
  ],
  "BV1th411z7sn:29": [
    "P29 约 26 分钟",
    "基础",
    4,
    "串口收发卡住时，用文本数据包示例排查。"
  ],
  "BV1pX4y1S7Dq": [
    "29 分 40 秒",
    "入门",
    4,
    "第一次多人联调前，先会提交、同步和处理冲突。"
  ],
  "BV1Cz411e7ei": [
    "先留 15 分钟（片长待核）",
    "进阶",
    4,
    "适合做驱动的同学，先了解转矩环和旋变。"
  ],
  "BV1J5411c7Jv": [
    "22 集，先留 20 分钟（片长待核）",
    "进阶",
    4,
    "已有 PWM 基础，想把 FOC 的控制链路串起来。"
  ],
  "BV1hv4y1g7s3": [
    "一次查 1 节（片长待核）",
    "进阶",
    4,
    "适合做 STM32 电机驱动，按 PWM、编码器或 FOC 查课。"
  ],
  "BV1gHSyY3E6q": [
    "P2 约 16 分钟",
    "入门",
    5,
    "画板前先认识阻容、MOS 和电源保护。"
  ],
  "BV1At421h7Ui": [
    "推荐片段约 30 分钟",
    "入门",
    4,
    "适合第一次用嘉立创 EDA，跟画一块小板。"
  ],
  "BV1wD4y1o7AS": [
    "先留 20 分钟（片长待核）",
    "入门",
    4,
    "视觉零基础先补 Python 语法，不必刷全栈。"
  ],
  "BV14A411C7ZE": [
    "先留 20 分钟（片长待核）",
    "基础",
    4,
    "能写 Python 再练 OpenCV 图像处理。"
  ],
  "BV1L7411a7uL": [
    "先留 20 分钟（片长待核）",
    "基础",
    3,
    "需要控制仿真时再学模型搭建。"
  ],
  "BV1iw411Z7HZ": [
    "先留 20 分钟（片长待核）",
    "入门",
    3,
    "机械方向入门，练零件和装配建模。"
  ],
  "BV1Hx411f772": [
    "先留 20 分钟（片长待核）",
    "入门",
    3,
    "接手二维图纸或电气 CAD 工作时选看。"
  ],
  "BV1SY411L7rJ": [
    "先留 20 分钟看项目（片长待核）",
    "基础",
    4,
    "会 GPIO、PWM 和串口后，用小车做一次联调。"
  ],
  "BV1YMqzYhExN": [
    "先留 10 分钟看项目入口（片长待核）",
    "进阶",
    3,
    "会基础电机驱动再看平衡车，开箱集不算总工时。"
  ]
};

export const MOTOR_SHORT_PATH = "电机驱动方向：C 会改小段代码就上板。用低压开发板先练定时器/PWM → ADC 读数 → 串口看波形数据；再学调速和反馈，最后接 FOC。不必先学完整套 C、CAN 或 FreeRTOS。";
export const ELECTIVE_CHECKPOINTS = {
  "BV1Cz411e7ei": "能说清转矩指令和旋变角度各做什么。",
  "BV1J5411c7Jv": "能画出电流采样到三相 PWM 的链路。",
  "BV1hv4y1g7s3": "先选用得上的章节，能对应 PWM、采样或编码器到代码。",
  "BV1gHSyY3E6q": "能在图上认出电源、保护、去耦和 MOS 开关。",
  "BV1At421h7Ui": "能从原理图走到简单 PCB，并跑一次规则检查。",
  "BV1wD4y1o7AS": "能写函数、遍历列表并读写文件；跳过 Web 全栈。",
  "BV14A411C7ZE": "能读图、灰度化并做一次阈值分割。",
  "BV1L7411a7uL": "会搭一个简单模型，并用示波器模块看输出。",
  "BV1iw411Z7HZ": "能用草图和拉伸画出一个零件；装配用到再学。",
  "BV1Hx411f772": "能画线、标尺寸、导出二维图。",
  "BV1SY411L7rJ": "先实现 PWM 调速、串口观测；不用全做。",
  "BV1YMqzYhExN": "完成小车基础后再选做；先看懂姿态反馈，暂不要求调平衡。"
};
