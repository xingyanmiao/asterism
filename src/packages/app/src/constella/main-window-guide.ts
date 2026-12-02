// The guided tour steps shown from the main window.
import type { SettingsStep } from "../guide/plan";
import { openSettingsSteps } from "../guide/steps";

export const guideSteps: SettingsStep[] = [
  ...openSettingsSteps.filter((step) => step.page === "display"),
  {
    id: "agents-page",
    page: "extensions",
    anchor: "agents-list",
    title: ["Members", "成员"],
    body: [
      "Open a member’s details to view its accounts and settings.",
      "打开成员卡片的详情，查看账号和设置。",
    ],
  },
  {
    id: "valuation-prices",
    page: "prices",
    anchor: "valuation-prices",
    title: ["Valuation prices", "估值单价"],
    body: [
      "Expand this section to see the prices used for estimates.",
      "展开这里查看用量估算所用的单价。",
    ],
  },
];
