# 产品手册

本手册用来检查长文档的阅读体验：多级标题、大纲、折叠、图表与图片的默认尺寸。中文与 English 混排时，词与词之间应当留出恰当的空隙，例如在 VS Code 中使用 iMark 编辑 Markdown 文档。

跳到 [[#部署流程]]，或者 [数据模型](#数据模型)。

## 快速开始

先安装扩展，再打开任意一个 `.md` 文件。编辑器默认进入实时预览：光标所在的行显示源码，离开后立即渲染。阅读时间较长的文档，行距与栏宽会明显影响疲劳程度，因此这两项都可以在外观面板里调整。

### 安装

从扩展市场安装，或者使用命令行。

```bash
code --install-extension PORTWAYLABS.imark
```

### 第一篇笔记

1. 新建文件
2. 输入标题
   1. 用 `#` 开头
   2. 再写正文
3. 保存

#### 标题的写法

每个 `#` 代表一级，最多六级。

##### 为什么不超过四级

层级过深时读者很难记住自己在哪里，大纲也会变得难以浏览。

## 架构

### 总体结构

```mermaid
flowchart TB
  subgraph 宿主
    A[TextDocument] --> B[同步]
  end
  subgraph 网页视图
    C[CodeMirror] --> D[渲染]
    D --> E[大纲]
  end
  B <--> C
```

### 请求过程

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户
  participant W as 网页视图
  participant H as 扩展宿主
  participant F as 文件系统
  U->>W: 输入文字
  W->>H: 增量修改
  H->>F: 写入缓冲
  F-->>H: 完成
  H-->>W: 确认
  U->>W: 切换主题
  W->>H: 保存设置
  loop 每次外部修改
    F->>H: 文件变化
    H->>W: 最小差异
  end
  alt 冲突
    H->>U: 提示
  else 正常
    W->>U: 刷新
  end
  Note over W,H: 两侧各自保留一份文本
```

### 宽流程

```mermaid
flowchart LR
  A[需求] --> B[设计] --> C[开发] --> D[代码评审] --> E[自动化测试] --> F[预发布] --> G[灰度] --> H[全量] --> I[监控] --> J[复盘] --> K[归档] --> L[下一轮]
```

## 数据模型

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `title` | string | 标题 |
| `updatedAt` | number | 更新时间 |

```mermaid
erDiagram
  USER ||--o{ NOTE : writes
  NOTE ||--|{ HEADING : has
  NOTE }o--o{ TAG : marked
  USER { string id string name }
  NOTE { string id string title }
  HEADING { int level string text }
  TAG { string name }
```

### 统计

```mermaid
xychart-beta
  title "每周字数"
  x-axis ["一", "二", "三", "四", "五", "六", "日"]
  y-axis "字数" 0 --> 1200
  bar [200, 450, 700, 950, 620, 300, 880]
  line [180, 380, 640, 900, 700, 420, 760]
```

```mermaid
pie showData
  title 时间分配
  "写作" : 38
  "阅读" : 24
  "整理" : 16
  "讨论" : 12
  "其他" : 10
```

## 部署流程

### 发布计划

```mermaid
gantt
  title 发布计划
  dateFormat YYYY-MM-DD
  section 开发
  编辑器核心 :done, a1, 2026-09-01, 12d
  主题系统   :active, a2, after a1, 8d
  section 发布
  灰度       :crit, a3, after a2, 5d
  全量       :a4, after a3, 3d
```

### 图片

大图应当完整地出现在一屏之内：

![示意图](long-image.svg)

指定宽度的图片保持原样：

![示意图|160](long-image.svg)

> [!info] 提示
> 图表里的文字应当与正文大小相近。
>
> ```mermaid
> flowchart LR
>   X[标注里的图] --> Y[也要适中]
> ```

## 附录

### 词汇表

Outline
: 大纲，按标题生成。

### 参考资料

- [Obsidian](https://obsidian.md)
- [CodeMirror](https://codemirror.net)

最后一段。The quick brown fox jumps over the lazy dog, and then it does so again to fill the line with enough English words to wrap at least once in the default column width.
