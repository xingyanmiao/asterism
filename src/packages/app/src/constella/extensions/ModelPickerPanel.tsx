import { Check, PenLine, Search, Sparkles, X } from "lucide-react";
import * as React from "react";
import { ModelVariantBar } from "./ModelVariantBar";
import type {
  ModelCompany,
  ModelCompanyGroup,
  ModelEntry,
  ModelVariant,
} from "./model-grouping";
import type { ModelSelection } from "./model-query";

export interface PopoverBox {
  readonly top?: number;
  readonly bottom?: number;
  readonly left: number;
  readonly width: number;
  readonly maxHeight: number;
}

export interface ModelPickerPanelProps {
  popoverId: string;
  box: PopoverBox;
  groups: readonly ModelCompanyGroup[];
  visibleModels: readonly ModelEntry[];
  resolvedCompany: ModelCompany | null;
  saved: ModelSelection | null;
  activeVariantModel: ModelEntry | null;
  activeVariant: ModelVariant | null;
  query: string;
  searching: boolean;
  showCompanies: boolean;
  loading: boolean;
  isAutoActive: boolean;
  highlightIdx: number;
  popoverRef: React.RefObject<HTMLDivElement | null>;
  onQueryChange: (next: string) => void;
  onSelectCompany: (company: ModelCompany) => void;
  onHighlightChange: (index: number) => void;
  onSelectModel: (model: ModelEntry) => void;
  onSelectVariant: (variant: ModelVariant) => void;
  onSelectAuto: () => void;
  onOpenCustom: () => void;
  onClose: (returnFocus: boolean) => void;
}

export function modelUid(model: ModelEntry): string {
  return `${model.company}::${model.key}`;
}

function modelMetaSummary(model: ModelEntry): string | null {
  if (model.variants.length <= 1) return null;
  const parts: string[] = [];
  if (model.efforts.length > 1) parts.push(`${model.efforts.length} 档`);
  if (model.hasFast) parts.push("快速");
  if (model.hasThinkingToggle) parts.push("思考");
  return parts.length > 0 ? parts.join(" · ") : `${model.variants.length} 变体`;
}

export function ModelPickerPanel(props: ModelPickerPanelProps) {
  const { groups, visibleModels, saved, activeVariantModel, highlightIdx } =
    props;
  const searchRef = React.useRef<HTMLInputElement>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const listboxId = React.useId();

  React.useEffect(() => {
    const timer = window.setTimeout(() => searchRef.current?.focus(), 10);
    return () => window.clearTimeout(timer);
  }, []);

  React.useEffect(() => {
    itemRefs.current[highlightIdx]?.scrollIntoView({ block: "nearest" });
  }, [highlightIdx, visibleModels.length]);

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      props.onClose(true);
      return;
    }
    if (visibleModels.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      props.onHighlightChange((highlightIdx + 1) % visibleModels.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      props.onHighlightChange(
        (highlightIdx - 1 + visibleModels.length) % visibleModels.length,
      );
    } else if (
      e.key === "Enter" &&
      document.activeElement === searchRef.current
    ) {
      e.preventDefault();
      const target = visibleModels[highlightIdx];
      if (!target) return;
      if (
        target.variants.length > 1 &&
        activeVariantModel &&
        modelUid(activeVariantModel) === modelUid(target)
      ) {
        props.onClose(true);
      } else {
        props.onSelectModel(target);
      }
    }
  };

  const handleCompanyKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const next = groups[(index + delta + groups.length) % groups.length];
      if (next) props.onSelectCompany(next.company);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      searchRef.current?.focus();
    }
  };

  const activeOptionId =
    visibleModels[highlightIdx] !== undefined
      ? `${listboxId}-opt-${highlightIdx}`
      : undefined;

  return (
    <div
      ref={props.popoverRef}
      id={props.popoverId}
      role="dialog"
      aria-label="选择模型"
      className="constella-ext__model-popover"
      style={{
        top: props.box.top,
        bottom: props.box.bottom,
        left: props.box.left,
        width: props.box.width,
        maxHeight: props.box.maxHeight,
      }}
      onKeyDown={handlePanelKeyDown}
    >
      <div className="constella-ext__model-search-row">
        <Search
          size={15}
          className="constella-ext__model-search-icon"
          aria-hidden="true"
        />
        <input
          ref={searchRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-label="搜索模型"
          className="constella-ext__model-search-input"
          placeholder="搜索模型名称或 ID（如 opus、5.5、luna）…"
          value={props.query}
          onChange={(e) => props.onQueryChange(e.target.value)}
        />
        {props.query ? (
          <button
            type="button"
            className="constella-ext__model-clear-btn"
            aria-label="清空搜索"
            onClick={() => {
              props.onQueryChange("");
              searchRef.current?.focus();
            }}
          >
            <X size={14} />
          </button>
        ) : null}
      </div>

      <div
        className="constella-ext__model-body"
        data-single-col={
          props.searching || !props.showCompanies ? "true" : "false"
        }
      >
        {!props.searching && props.showCompanies ? (
          <div
            className="constella-ext__scroll constella-ext__model-companies"
            role="tablist"
            aria-label="模型公司"
            aria-orientation="vertical"
          >
            {groups.map((group, idx) => {
              const active = group.company === props.resolvedCompany;
              const hasSaved = saved?.company === group.company;
              return (
                <button
                  key={group.company}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className="constella-ext__model-company-btn"
                  data-active={active ? "true" : "false"}
                  onClick={() => props.onSelectCompany(group.company)}
                  onKeyDown={(e) => handleCompanyKeyDown(e, idx)}
                >
                  <span className="constella-ext__model-company-name">
                    {hasSaved ? (
                      <span
                        className="constella-ext__model-saved-dot"
                        aria-hidden="true"
                      />
                    ) : null}
                    {group.company}
                  </span>
                  <span className="constella-ext__model-company-count">
                    {group.models.length}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}

        <div
          id={listboxId}
          role="listbox"
          aria-label="可选模型列表"
          className="constella-ext__scroll constella-ext__model-list"
        >
          {visibleModels.length === 0 ? (
            <div className="constella-ext__model-empty">
              {props.loading
                ? "正在读取可用模型…"
                : props.searching
                  ? "未找到匹配的模型，试试其他关键词或下方「手填模型…」"
                  : "暂无可选模型，可点下方「手填模型…」直接输入"}
            </div>
          ) : (
            visibleModels.map((model, index) => {
              const uid = modelUid(model);
              const isSaved = saved !== null && modelUid(saved.model) === uid;
              const meta = modelMetaSummary(model);
              return (
                <button
                  key={uid}
                  ref={(node) => {
                    itemRefs.current[index] = node;
                  }}
                  id={`${listboxId}-opt-${index}`}
                  type="button"
                  role="option"
                  aria-selected={isSaved}
                  className="constella-ext__model-item"
                  data-active={isSaved ? "true" : "false"}
                  data-highlighted={index === highlightIdx ? "true" : "false"}
                  onMouseEnter={() => props.onHighlightChange(index)}
                  onClick={() => props.onSelectModel(model)}
                >
                  <span className="constella-ext__model-item-main">
                    <span className="constella-ext__model-item-name">
                      {model.name}
                    </span>
                    {props.searching && props.showCompanies ? (
                      <span className="constella-ext__model-company-pill">
                        {model.company}
                      </span>
                    ) : null}
                  </span>
                  <span className="constella-ext__model-item-right">
                    {meta ? (
                      <span className="constella-ext__model-item-meta">
                        {meta}
                      </span>
                    ) : null}
                    {isSaved ? (
                      <Check
                        size={14}
                        className="constella-ext__model-check"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {activeVariantModel &&
      props.activeVariant &&
      activeVariantModel.variants.length > 1 ? (
        <ModelVariantBar
          model={activeVariantModel}
          variant={props.activeVariant}
          onSelectVariant={props.onSelectVariant}
          onDone={() => props.onClose(true)}
        />
      ) : null}

      <div className="constella-ext__model-footer">
        <button
          type="button"
          className="constella-ext__model-footer-btn"
          data-active={props.isAutoActive ? "true" : "false"}
          onClick={props.onSelectAuto}
        >
          <Sparkles size={13} aria-hidden="true" />
          <span>自动检测（不覆盖）</span>
          {props.isAutoActive ? <Check size={13} aria-hidden="true" /> : null}
        </button>
        <button
          type="button"
          className="constella-ext__model-footer-btn"
          onClick={props.onOpenCustom}
        >
          <PenLine size={13} aria-hidden="true" />
          <span>手填模型…</span>
        </button>
      </div>
    </div>
  );
}
