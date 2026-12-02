import { ChevronDown } from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";
import { ModelPickerPanel, modelUid } from "./ModelPickerPanel";
import type { PopoverBox } from "./ModelPickerPanel";
import { groupModels } from "./model-grouping";
import type { ModelCompany, ModelEntry } from "./model-grouping";
import {
  findModelSelection,
  formatVariantBadges,
  searchGroupedModels,
} from "./model-query";
import type { ModelOption } from "./types";

export interface ModelPickerProps {
  id?: string;
  value: string;
  options: readonly ModelOption[];
  loading?: boolean;
  inherited?: boolean;
  autoLabel?: string;
  isAutoActive?: boolean;
  onChange: (nextModelId: string) => void;
  onOpenCustom: () => void;
}

function computePopoverBox(
  trigger: DOMRect,
  multiCompany: boolean,
): PopoverBox {
  const margin = 12;
  const gap = 6;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const targetWidth = multiCompany ? 520 : Math.max(trigger.width, 340);
  const width = Math.min(targetWidth, Math.max(260, vw - margin * 2));
  const rawLeft = trigger.right - width;
  const left = Math.max(margin, Math.min(rawLeft, vw - width - margin));

  const spaceBelow = vh - trigger.bottom - gap - margin;
  const spaceAbove = trigger.top - gap - margin;
  const openBelow = spaceBelow >= 340 || spaceBelow >= spaceAbove;

  if (openBelow) {
    return {
      top: Math.max(margin, trigger.bottom + gap),
      left,
      width,
      maxHeight: Math.max(220, Math.min(520, spaceBelow)),
    };
  }
  return {
    bottom: Math.max(margin, vh - trigger.top + gap),
    left,
    width,
    maxHeight: Math.max(220, Math.min(520, spaceAbove)),
  };
}

export function ModelPicker({
  id,
  value,
  options,
  loading = false,
  inherited = false,
  autoLabel = "自动检测",
  isAutoActive = false,
  onChange,
  onOpenCustom,
}: ModelPickerProps) {
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const popoverId = React.useId();

  const [open, setOpen] = React.useState(false);
  const [darkPortal, setDarkPortal] = React.useState(false);
  const [box, setBox] = React.useState<PopoverBox | null>(null);
  const [query, setQuery] = React.useState("");
  const [activeCompany, setActiveCompany] = React.useState<ModelCompany | null>(
    null,
  );
  const [focusedUid, setFocusedUid] = React.useState<string | null>(null);
  const [highlightIdx, setHighlightIdx] = React.useState(0);

  const groups = React.useMemo(() => groupModels(options), [options]);
  const saved = React.useMemo(
    () => findModelSelection(groups, value),
    [groups, value],
  );
  const isMissing = Boolean(value) && !saved;
  const showCompanies = groups.length > 1;
  const searching = query.trim().length > 0;

  const resolvedCompany = React.useMemo<ModelCompany | null>(() => {
    if (activeCompany && groups.some((g) => g.company === activeCompany)) {
      return activeCompany;
    }
    return saved?.company ?? groups[0]?.company ?? null;
  }, [activeCompany, groups, saved]);

  const searchMatches = React.useMemo(
    () => (searching ? searchGroupedModels(groups, query) : []),
    [groups, query, searching],
  );

  const visibleModels = React.useMemo<readonly ModelEntry[]>(() => {
    if (searching) return searchMatches.map((m) => m.model);
    return groups.find((g) => g.company === resolvedCompany)?.models ?? [];
  }, [searching, searchMatches, groups, resolvedCompany]);

  const activeVariantModel = React.useMemo<ModelEntry | null>(() => {
    if (!focusedUid) return null;
    for (const g of groups) {
      const hit = g.models.find((m) => modelUid(m) === focusedUid);
      if (hit) return hit;
    }
    return null;
  }, [groups, focusedUid]);

  const activeVariant = React.useMemo(() => {
    if (!activeVariantModel) return null;
    if (saved && modelUid(saved.model) === modelUid(activeVariantModel)) {
      return saved.variant;
    }
    return activeVariantModel.defaultVariant;
  }, [activeVariantModel, saved]);

  const closePopover = React.useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  const openPopover = React.useCallback(() => {
    const el = triggerRef.current;
    if (el) {
      setDarkPortal(el.closest(".constella-ext--dark") !== null);
      setBox(computePopoverBox(el.getBoundingClientRect(), groups.length > 1));
    }
    const initCompany = saved?.company ?? groups[0]?.company ?? null;
    const initModels =
      groups.find((g) => g.company === initCompany)?.models ?? [];
    const savedIdx = saved
      ? initModels.findIndex((m) => m.key === saved.model.key)
      : -1;
    setQuery("");
    setActiveCompany(initCompany);
    setFocusedUid(saved ? modelUid(saved.model) : null);
    setHighlightIdx(savedIdx >= 0 ? savedIdx : 0);
    setOpen(true);
  }, [groups, saved]);

  React.useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      setBox(computePopoverBox(el.getBoundingClientRect(), showCompanies));
    };
    updatePosition();
    const handleScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && popoverRef.current?.contains(target)) {
        return;
      }
      updatePosition();
    };
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open, showCompanies]);

  const handleSelectCompany = React.useCallback(
    (company: ModelCompany) => {
      setActiveCompany(company);
      const list = groups.find((g) => g.company === company)?.models ?? [];
      const savedIdx =
        saved && saved.company === company
          ? list.findIndex((m) => m.key === saved.model.key)
          : -1;
      setHighlightIdx(savedIdx >= 0 ? savedIdx : 0);
    },
    [groups, saved],
  );

  const handleSelectModel = React.useCallback(
    (model: ModelEntry) => {
      if (model.variants.length <= 1) {
        onChange(model.defaultVariant.id);
        closePopover(true);
        return;
      }
      const uid = modelUid(model);
      setFocusedUid(uid);
      setActiveCompany(model.company);
      const nextVariant =
        saved && modelUid(saved.model) === uid
          ? saved.variant
          : model.defaultVariant;
      onChange(nextVariant.id);
    },
    [onChange, closePopover, saved],
  );

  const safeHighlightIdx =
    visibleModels.length > 0
      ? Math.min(highlightIdx, visibleModels.length - 1)
      : 0;
  const triggerBadges = saved
    ? formatVariantBadges(saved.variant, saved.model)
    : [];

  return (
    <div className="constella-ext__model-picker" data-slot="model-picker">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="constella-ext__model-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        data-open={open ? "true" : "false"}
        data-inherited={inherited ? "true" : "false"}
        data-missing={isMissing && !loading ? "true" : "false"}
        onClick={() => (open ? closePopover(true) : openPopover())}
        onKeyDown={(e) => {
          if (!open && e.key === "ArrowDown") {
            e.preventDefault();
            openPopover();
          }
        }}
      >
        <span className="constella-ext__model-trigger-body">
          {!value ? (
            <span className="constella-ext__model-trigger-name">
              {autoLabel}
            </span>
          ) : saved ? (
            <>
              <span className="constella-ext__model-trigger-name">
                {saved.model.name}
              </span>
              {triggerBadges.map((badge) => (
                <span key={badge} className="constella-ext__model-badge">
                  {badge}
                </span>
              ))}
            </>
          ) : (
            <>
              <span className="constella-ext__model-trigger-mono">{value}</span>
              {!loading ? (
                <span className="constella-ext__model-missing-tag">
                  （不在当前列表中）
                </span>
              ) : null}
            </>
          )}
        </span>
        <ChevronDown
          size={15}
          className="constella-ext__model-chevron"
          aria-hidden="true"
        />
      </button>

      {open && box && typeof document !== "undefined"
        ? createPortal(
            <div
              className={`constella-ext__popover-layer${darkPortal ? " constella-ext--dark" : ""}`}
              data-slot="model-picker-layer"
            >
              <div
                className="constella-ext__popover-backdrop"
                aria-hidden="true"
                onMouseDown={() => closePopover(false)}
              />
              <ModelPickerPanel
                popoverId={popoverId}
                box={box}
                groups={groups}
                visibleModels={visibleModels}
                resolvedCompany={resolvedCompany}
                saved={saved}
                activeVariantModel={activeVariantModel}
                activeVariant={activeVariant}
                query={query}
                searching={searching}
                showCompanies={showCompanies}
                loading={loading}
                isAutoActive={isAutoActive}
                highlightIdx={safeHighlightIdx}
                popoverRef={popoverRef}
                onQueryChange={(next) => {
                  setQuery(next);
                  setHighlightIdx(0);
                }}
                onSelectCompany={handleSelectCompany}
                onHighlightChange={setHighlightIdx}
                onSelectModel={handleSelectModel}
                onSelectVariant={(next) => onChange(next.id)}
                onSelectAuto={() => {
                  onChange("");
                  closePopover(true);
                }}
                onOpenCustom={() => {
                  closePopover(false);
                  onOpenCustom();
                }}
                onClose={closePopover}
              />
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
