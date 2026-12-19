# 我不知道叫啥你搞一个高大上的 3D 游戏规格

```json
{
  "contractVersion": 1,
  "engine": "liko3d",
  "dimension": "3d",
  "archetype": "first-person",
  "viewport": {"orientation": "horizontal", "width": 1280, "height": 720, "resizeMode": "fill"},
  "camera": {"mode": "first-person", "projection": "perspective"},
  "controls": ["keyboard", "mouse", "touch"],
  "simulation": {"mode": "variable-step"},
  "p0": ["core-loop", "win-fail", "restart"],
  "entities": ["player", "enemy", "loot-pickup", "supply-crate", "extraction-zone", "weapon-viewmodel"],
  "requiredAssets": [
    {"id": "player-viewmodel", "type": "procedural", "role": "model", "target": "player", "source": "code", "required": true},
    {"id": "enemy-soldier", "type": "procedural", "role": "model", "target": "enemy", "source": "code", "required": true},
    {"id": "loot-item", "type": "procedural", "role": "model", "target": "loot-pickup", "source": "code", "required": true},
    {"id": "supply-crate", "type": "procedural", "role": "model", "target": "environment", "source": "code", "required": true},
    {"id": "industrial-building", "type": "procedural", "role": "model", "target": "environment", "source": "code", "required": true},
    {"id": "fx-particles", "type": "image", "role": "vfx", "target": "vfx", "source": "preset:fx-particles", "required": true},
    {"id": "shoot-pistol", "type": "sfx", "role": "sfx", "target": "firearm-shot", "source": "generate", "required": true},
    {"id": "shoot-rifle", "type": "sfx", "role": "sfx", "target": "firearm-shot", "source": "generate", "required": true},
    {"id": "hit-mark", "type": "sfx", "role": "sfx", "target": "hit-confirm", "source": "generate", "required": true},
    {"id": "enemy-down", "type": "sfx", "role": "sfx", "target": "enemy-death", "source": "generate", "required": true},
    {"id": "pickup-loot", "type": "sfx", "role": "sfx", "target": "collect-loot", "source": "generate", "required": true},
    {"id": "use-med", "type": "sfx", "role": "sfx", "target": "heal", "source": "generate", "required": true},
    {"id": "reload-weapon", "type": "sfx", "role": "sfx", "target": "reload", "source": "generate", "required": true},
    {"id": "ui-click", "type": "sfx", "role": "sfx", "target": "ui-click", "source": "generate", "required": true},
    {"id": "extract-success", "type": "sfx", "role": "sfx", "target": "extraction", "source": "generate", "required": true},
    {"id": "raid-fail", "type": "sfx", "role": "sfx", "target": "defeat", "source": "generate", "required": true}
  ],
  "degradedAssets": [],
  "codeRefs": ["engine-core", "rendering", "interaction-physics", "ui-audio", "assets"],
  "debug": {
    "dataKeys": ["phase", "difficulty", "hp", "armor", "ammo", "reserve", "kills", "lootValue", "lootCount", "bagOpen"],
    "actions": ["restart", "start-raid", "use-med", "toggle-bag"],
    "objectRoles": ["player", "enemy", "extraction-zone", "loot-pickup"],
    "ui": ["hud", "briefing", "settlement"]
  },
  "acceptance": [
    {
      "id": "AC-01",
      "path": ["briefing", "start-raid", "move", "aim-fire", "pickup-loot", "open-bag", "extract", "settlement", "restart"],
      "viewports": ["desktop"],
      "assertions": ["战备界面可选武器/药品/容器与普通/机密/绝密难度并进入战局", "WASD 产生相对场景位移，鼠标转动视角，左键开火命中敌人并扣减其血量", "靠近物资按 E 拾取并进入背包，Tab 背包可见已拾取物品与价值", "进入撤离区完成读条后结算显示撤离成功与带出物资价值，阵亡则结算失败且本局拾取物丢失", "重开后回到战备，局内血量、弹药、击杀与拾取物重置"]
    },
    {
      "id": "AC-02",
      "path": ["briefing", "start-raid", "touch-move", "touch-look", "touch-fire", "touch-med"],
      "viewports": ["mobile"],
      "assertions": ["左半屏隐形摇杆推动玩家位移，右半屏拖动转动视角", "触控开火按钮可射击，药品按钮可回血，按钮热区不小于 40 CSS px", "竖屏进行态 HUD 不遮挡准星与前进方向，物资与敌人可辨"]
    }
  ],
  "sourceRefs": ["docs/sources/user-request.md", "docs/sources/brief-daf171f8f82545c8.json"]
}
```

## 核心循环与操作

塔科夫式第一人称战术搜打撤：

1. **战备阶段**：玩家在战备界面选择主武器、药品与容器（背包/弹挂/保险箱），选择地图与难度（普通 / 机密 / 绝密），确认后进入战局。
2. **搜打撤阶段**：第一人称进入废弃苏式工业区，在混凝土建筑、集装箱与物资箱之间搜索武器、弹药、变卖物、药品与容器；巡逻的 AI 敌人发现玩家后追击并开火；玩家可用药品回复生命值，在区域内交火、拾取战利品。
3. **撤离**：抵达地图北侧撤离区，站入光柱范围完成 3 秒撤离读条；读条期间受到伤害会中断读条。成功撤离带出本局全部拾取物并进入结算；血量归零则阵亡，本局拾取物全部丢失，进入失败结算。
4. **结算与重开**：结算展示带出物资清单、总价值、击杀数与存活时间；从结算可返回战备重新配装。

输入映射：

| 意图 | 桌面端 | 触屏端 |
| --- | --- | --- |
| 移动 | WASD / 方向键 | 左半屏隐形摇杆 |
| 视角 | 鼠标移动（指针锁定） | 右半屏拖动 |
| 射击 | 鼠标左键（按住连发） | 右侧开火按钮（按住连发） |
| 换弹 | R | 换弹按钮 |
| 拾取/搜索 | E | 拾取按钮（靠近目标时高亮） |
| 背包 | Tab | 背包按钮 |
| 使用药品 | Q（当前药品槽） | 药品按钮 |
| 暂停/释放指针 | Esc | 暂停按钮 |

## 状态与流程

阶段：`briefing`（战备）→ `raid`（战局进行）→ `extracted`（撤离成功结算）/ `killed`（阵亡结算）→ 回到 `briefing`。

- 战备到战局：校验所选武器/药品/容器合法后按难度生成敌人、物资与撤离区；玩家生于南侧出生点，满血、满甲、按武器初始弹药与备弹装填。
- 战局内：背包打开时世界暂停模拟（敌人停火）；其余时间移动、交战、拾取与撤离读条连续推进。
- 撤离成功：先停止规则模拟，保留击杀/拾取数据，播放撤离反馈演出后切结算。
- 阵亡：敌人攻击使血量 ≤0 立即进入失败结算；本局拾取物清空，带入装备回到战备默认。
- 重开：从结算或暂停菜单回到战备；重置血量、护甲、弹药、备弹、击杀数、拾取清单、撤离读条与位置；战备阶段选定的武器/药品/容器保留为下一局带入配置。

## 世界与关卡

- 场景：80m × 80m 废弃苏式工业区，四周混凝土围墙封边；北侧为撤离区，南侧为出生点。
- 结构：两栋多层混凝土厂房（弹孔、剥落油漆、破碎窗洞）、成排生锈集装箱、零散战术物资箱与弹药箱、废墟碎块、泥水坑（反射灰暗天空）、湿沥青道路。
- 可交互对象：物资箱（搜索后产出 1–3 件随机物资）、地面拾取物（武器/弹药/变卖物/药品/容器）、敌人巡逻兵、撤离区光柱。
- 碰撞：玩家与敌人按胶囊/AABB 与墙体、建筑、集装箱做简单运动学碰撞；拾取与撤离按距离判定；子弹用射线扫掠命中。
- 难度分级：

| 难度 | 敌人数 | 敌人血量 | 敌人单发伤害 | 拾取物价值系数 |
| --- | --- | --- | --- | --- |
| 普通 | 3 | 100 | 8 | 1.0 |
| 机密 | 4 | 140 | 12 | 1.6 |
| 绝密 | 5 | 180 | 16 | 2.3 |

## 镜头、输入与界面布局

- 第一人称透视相机，视点高 1.7m，near 0.05 / far 200；持枪手模型挂在相机局部坐标右下前方，近裁剪面不切断枪械。
- 进行态 3D 画布铺满视口；常驻 HUD 仅保留：血量/护甲条、弹药计数、当前药品与数量、背包容量占用、撤离/方位提示、准星；桌面常驻不透明面板面积 ≤15%，触屏 ≤20%。
- 战备、背包、结算为模态面板，打开时暂停世界；背包为右侧抽屉，不遮挡中央准星与前方视野。
- 桌面：指针锁定由点击画布/开火手势触发，Esc 退出锁定；失焦后释放输入并可恢复。
- 触屏：左半屏摇杆移动，右半屏拖动视角；开火、换弹、拾取、药品、背包按钮放在右侧与底部安全区边缘，热区 ≥40 CSS px，不遮挡准星。

## 模拟与碰撞

- 帧率无关移动与瞄准，delta 上限 0.1s；规则模拟与视觉反馈分离，结算后演出粒子继续更新。
- 玩家移动速度 4.6 m/s（步行）；敌人巡逻 1.6 m/s，追击 3.4 m/s。
- 碰撞：墙体/建筑/集装箱用 AABB 阻挡；玩家胶囊半径 0.35m；敌人按同规则避让。
- 射击：相机前向射线做命中检测，命中墙体/集装箱留命中火花，命中敌人按部位扣血；高速射击在固定步内不穿墙。
- 敌人 AI：巡逻路点往返 → 进入警戒半径（普通 18m / 机密 22m / 绝密 26m）并看到玩家后追击 → 保持 8–14m 交战距离，按射速开火，受击后短硬直；脱离视线 6 秒后回到巡逻。

## P0 内容与参数

武器（程序建模，烤蓝金属 + 哑光工程塑料 + 尼龙护木）：

| 武器 | 单发伤害 | 弹匣 | 备弹 | 射速间隔 | 换弹时长 | 定位 |
| --- | --- | --- | --- | --- | --- | --- |
| P-9 手枪 | 25 | 12 | 36 | 0.28s | 1.4s | 初始默认 |
| MP-9 冲锋枪 | 18 | 30 | 90 | 0.09s | 1.8s | 战备可选 |
| AK-74 步枪 | 38 | 30 | 90 | 0.12s | 2.1s | 战备可选 |

药品：

| 药品 | 回复 | 携带上限 | 说明 |
| --- | --- | --- | --- |
| 绷带 | 30 HP | 2 | 快速包扎 |
| 急救包 | 70 HP | 1 | 大额回复 |
| 止痛注射器 | 40 HP | 1 | 瞬间回复 |

容器：

| 容器 | 背包格数 | 说明 |
| --- | --- | --- |
| 小型背包 | 6 | 战备默认 |
| 战术弹挂 | 10 | 战备可选 |
| 保险箱 | 6 | 高价值物优先存放，阵亡时保险箱内物品保留一半 |

变卖物（价值随难度系数缩放）：军用电台 1200、金表 2600、军用酒壶 900、情报文件 1800、电子元件 700、金项链 3200、螺栓套件 500。
武器/弹药/药品为可直接使用或补充的战利品。

关键参数：

| key | 单位 | 默认/范围 | 影响的规则 | 生效时机 |
| --- | --- | --- | --- | --- |
| playerHp | HP | 100 | 阵亡阈值 | 开局/受击/用药 |
| playerArmor | 甲 | 50 | 受击先扣甲，护甲免伤 50% | 受击 |
| moveSpeed | m/s | 4.6 | 玩家位移 | 战局内 |
| alertRadius | m | 18/22/26 | 敌人进入警戒的距离 | 按难度 |
| extractChannel | s | 3.0 | 撤离读条时长 | 撤离区内 |
| enemyCount | 个 | 3/4/5 | 同屏敌人上限 | 按难度生成 |

P1 backlog：多张地图、武器改装与配件、腿部/头部部位伤害、背包拖拽整理、夜间与雨天关卡、脚步声与环境循环音。

## 素材需求

### 美术方向

- 风格关键词：硬核写实现代军事、塔科夫/三角洲战术美学、低饱和冷色调、阴天浓雾、硝烟漫射。
- 主色：钢灰 #3a4148、混凝土冷灰 #6b7072、铁锈褐 #5a4638、暗苔绿 #4a5245、雾蓝灰 #7d8a92。
- 材质倾向：风格化 PBR 哑光；金属烤蓝反光、工程塑料哑光、考杜拉尼龙粗织；表面带划痕、油污与泥垢。
- 轮廓：不做卡通描边，靠明暗与雾层区分轮廓；角色为真实人类比例。
- 风格前缀（所有程序模型共用）：写实苏联/现代军事废墟，低饱和冷灰，风化磨损表面，阴天漫射光。

### 实体尺度表

| 实体 | 尺寸(m) | 同屏上限 |
| --- | --- | --- |
| 玩家视点 | 高 1.7 | 1 |
| 敌人巡逻兵 | 高 1.78，肩宽 0.5 | 5 |
| 拾取物 | 0.2–0.5 | 24 |
| 物资箱 | 0.6×0.4×0.45 | 10 |
| 集装箱 | 6×2.6×2.6 | 8 |
| 厂房 | 12×6×10 | 2 |
| 围墙 | 高 2.5 | 环绕 |

### 材质覆盖表

| 对象类别 | 材质来源 | 说明 |
| --- | --- | --- |
| 地面/道路 | 程序材质（顶点色 + 噪声） | 湿沥青暗灰，泥水坑局部反光偏亮 |
| 墙体/厂房 | 程序材质（渐变 + 噪声色偏） | 混凝土冷灰，弹孔与剥落斑块用深色/浅色贴片 |
| 集装箱 | 程序材质（金属粗噪点） | 铁锈褐/暗苔绿，锈斑沿底边分布 |
| 物资箱/容器 | 程序材质（尼龙/金属） | 暗苔绿织物质感 + 金属包边 |
| 拾取变卖物 | 程序材质（金属/塑料） | 金银件小面积高反光，其余哑光 |
| 标记/撤离光柱 | 自发光半透明材质 | 冷青色光柱与地面环 |
| 子弹/弹壳 | 程序材质（黄铜金属） | 弹壳小实体抛出后落地/回收 |

## 体验与反馈

| 事件 | 强度 | 蓄势→峰值→收束 | 音效 ID | 节流/上限 |
| --- | --- | --- | --- | --- |
| 开火 | core | 枪口火光 + 烟瞬间峰值，后坐与震屏 0.15s 内收束 | shoot-pistol / shoot-rifle | 同武器冷却内不叠音 |
| 命中敌人 | core | 命中火花 + 伤害飘字，0–100ms 峰值，100–500ms 收束 | hit-mark | 每发命中一次 |
| 敌人倒地 | core | 倒地姿态 + 尘烟 + 击杀提示 | enemy-down | 每敌一次 |
| 拾取物资 | micro | 物品入包轻响 + 背包角标跳动 | pickup-loot | 50ms 冷却 |
| 使用药品 | core | 血量条回升 + 短暂绿光环绕 | use-med | 药品数量扣减后才可再用 |
| 换弹 | micro | 手部/枪械动作 + 机械声 | reload-weapon | 换弹期间不可开火 |
| 撤离成功 | wow | 光柱提亮 + 粒子上升 + 镜头轻缓 + 结算面板淡入 | extract-success | 每局一次 |
| 阵亡 | core | 画面压暗 + 红字提示 + 低沉音效 | raid-fail | 每局一次 |

## 性能与稳定性

- 同屏三角面 ≤300k（移动端）；敌人程序模型 ≤3k 面，拾取物 ≤300 面；重复箱体/集装箱用 InstancedMesh。
- 实时投影灯 1 盏（主方向光），PointLight 不投影；粒子池固定上限：命中火花 200、烟 60、弹壳 30。
- 弹壳、粒子、临时光点与撤离光柱均有 TTL 与回收；重开/切关释放全部几何、材质、纹理与监听。
- 不常驻本地开发服务器；音频资源按静态 `assets://<id>` 引用。

## 验收条件

- **AC-01（桌面）**：战备可选武器/药品/容器与三档难度并进入战局；WASD 位移、鼠标转向、左键开火命中敌人扣血；E 拾取入包，Tab 背包可见清单与价值；撤离区读条后成功结算带出物资，阵亡结算失败且拾取物丢失；重开后局内血量/弹药/击杀/拾取重置。
- **AC-02（触屏）**：摇杆移动、拖动视角、开火按钮射击、药品按钮回血；触控热区 ≥40 CSS px；竖屏 HUD 不遮挡准星与前进方向，物资与敌人可辨。
- 画面基线：冷色调浓雾工业区，混凝土/铁锈/尼龙材质区分清晰，实体接地无悬空，命中与撤离反馈有世界内 VFX 与音效；无纯色大面、方块粒子与穿模。
