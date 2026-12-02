import type { LucideIcon } from "lucide-react";
import { Boxes, Captions, Settings } from "lucide-react";

export interface NavigationItem {
  to: string;
  label: string;
  icon: LucideIcon;
  description: string;
}

export interface NavigationSection {
  title: string;
  items: NavigationItem[];
}

export const navigationSections: NavigationSection[] = [
  {
    title: "识别",
    items: [
      {
        to: "/",
        label: "工作台",
        icon: Captions,
        description: "导入视频，识别日语人声并导出文字",
      },
    ],
  },
  {
    title: "环境",
    items: [
      {
        to: "/models",
        label: "模型",
        icon: Boxes,
        description: "下载 Whisper 模型",
      },
    ],
  },
];

export const settingsNavigation: NavigationItem = {
  to: "/settings",
  label: "设置",
  icon: Settings,
  description: "基础环境、模型目录与识别线程",
};

export const allNavigationItems: NavigationItem[] = [
  ...navigationSections.flatMap((section) => section.items),
  settingsNavigation,
];

export function navigationForPath(pathname: string): NavigationItem | undefined {
  const items = allNavigationItems.filter((item) => {
    if (item.to === "/") return pathname === "/" || pathname.startsWith("/project/");
    return pathname.startsWith(item.to);
  });
  return items.sort((left, right) => right.to.length - left.to.length)[0];
}
