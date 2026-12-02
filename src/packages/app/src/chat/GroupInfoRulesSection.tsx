import { ScrollText } from "lucide-react";
import type { Group } from "./types";

export function GroupInfoRulesSection({ group }: { group: Group }) {
  const managed = Boolean(group.managed);
  return (
    <section
      className="constella-info__card"
      aria-labelledby="constella-info-rules-title"
    >
      <div className="constella-info__card-head">
        <div className="constella-info__card-title-row">
          <ScrollText size={15} aria-hidden="true" />
          <h2
            id="constella-info-rules-title"
            className="constella-info__card-title"
          >
            群规则
          </h2>
        </div>
        <span className="constella-info__mono-tag">群规则.md</span>
      </div>

      {!managed ? (
        <p className="constella-info__muted">
          这个旧群还没有群文件夹，暂不支持群规则。
        </p>
      ) : (
        <div className="constella-info__empty-box">
          <p className="constella-info__rules-path">
            ~/星汇/群聊/{group.id}/群规则.md
          </p>
          <p className="constella-info__muted">
            群规则对 AI 只读。当前后端尚未提供群规则.md
            的读写命令，待接入后可在此直接查看和编辑。
          </p>
        </div>
      )}
    </section>
  );
}
