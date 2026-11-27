import type { LucideIcon } from "lucide-react";
import {
  Boxes,
  Captions,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  Settings,
} from "lucide-react";

export interface NavigationItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
  shortcut?: string;
}

export interface NavigationSection {
  title: string;
  items: NavigationItem[];
}

export const navigationSections: NavigationSection[] = [
  {
    title: "工作区",
    items: [
      {
        to: "/",
        label: "工作台",
        icon: LayoutDashboard,
        description: "任务概览、硬件状态与最近项目",
        shortcut: "G D",
      },
      {
        to: "/projects",
        label: "项目",
        icon: FolderKanban,
        description: "导入素材、管理字幕项目与流水线",
        shortcut: "G P",
      },
    ],
  },
  {
    title: "模型",
    items: [
      {
        to: "/models",
        label: "模型中心",
        icon: Boxes,
        description: "浏览、下载与安装推理模型",
        shortcut: "G M",
      },
      {
        to: "/lab",
        label: "模型实验室",
        icon: FlaskConical,
        description: "兼容性测试、推理测试与多模型对比",
        shortcut: "G L",
      },
    ],
  },
  {
    title: "生产流程",
    items: [
      {
        to: "/review",
        label: "原文校对",
        icon: ListChecks,
        description: "多模型差异比较与日语原文确认",
        shortcut: "G R",
      },
      {
        to: "/editor",
        label: "字幕编辑器",
        icon: Captions,
        description: "双语字幕编辑、时间轴与导出",
        shortcut: "G E",
      },
    ],
  },
];

export const settingsNavigation: NavigationItem = {
  to: "/settings",
  label: "设置",
  icon: Settings,
  description: "外观、存储、推理与 LLM 连接",
  shortcut: "G S",
};

export const allNavigationItems: NavigationItem[] = [
  ...navigationSections.flatMap((section) => section.items),
  settingsNavigation,
];

export function navigationForPath(pathname: string): NavigationItem | undefined {
  return allNavigationItems.find((item) =>
    item.to === "/" ? pathname === "/" : pathname.startsWith(item.to),
  );
}
