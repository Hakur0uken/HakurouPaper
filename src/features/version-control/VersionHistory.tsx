import { useEffect, useMemo, useRef, useState } from "react";
import type { UiText } from "../../i18n";
import { platform, type VersionHistoryPage, type VersionRecord } from "../../platform";
import { layoutHistory } from "./historyGraph";
import "./versionHistory.css";

type Props = {
  documentPath: string;
  assetFolder: string | null;
  text: UiText;
  graph: boolean;
  onGraphChange: (graph: boolean) => void;
  repositoryBusy: boolean;
  selectedVersionId: string | null;
  onCompare: (version: VersionRecord) => void;
  onReviewChanges?: () => void;
};

function versionTime(timestamp: string) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? timestamp : date.toLocaleString();
}

const colors = ["#487253", "#4779a5", "#b07037", "#906099", "#288582", "#b55e64"];
const color = (lane: number) => colors[lane % colors.length];
const x = (lane: number) => 8 + lane * 14;

function HistoryGraph({ history, text }: { history: VersionHistoryPage; text: UiText }) {
  const rows = useMemo(() => layoutHistory(history.versions), [history.versions]);
  const columns = rows.reduce((max, row) => Math.max(max, row.width), 1);
  return <div className="history-graph" role="list" aria-label={text.historyView.graph}>
    {history.versions.map((version, index) => {
      const { lane, incoming, through, outgoing } = rows[index];
      const merge = outgoing.length > 1;
      const labels = history.refs[version.id] ?? [];
      const title = version.message || version.shortId;
      const details = [version.shortId, version.authorName, versionTime(version.timestamp)].filter(Boolean).join(" · ");
      return <div className="history-graph-row" role="listitem" key={version.id}
        title={[labels.join(" · "), title, details].filter(Boolean).join("\n")}>
        <svg width={columns * 14 + 2} height="58" aria-hidden="true" fill="none" strokeWidth="1.8">
          {through.map(track => <path key={track} d={`M${x(track)} 0V58`} stroke={color(track)} />)}
          {incoming.map(track => <path key={track} stroke={color(track)}
            d={`M${x(track)} 0C${x(track)} 16 ${x(lane)} 13 ${x(lane)} 29`} />)}
          {outgoing.map(target => <path key={target} stroke={color(target)}
            d={`M${x(lane)} 29C${x(lane)} 45 ${x(target)} 42 ${x(target)} 58`} />)}
          <circle cx={x(lane)} cy="29" r="4.4" stroke={color(lane)} fill={merge ? "#fbfaf7" : color(lane)} />
          {merge && <circle cx={x(lane)} cy="29" r="1.8" fill={color(lane)} />}
        </svg>
        <div className="history-graph-text">
          {(merge || labels.length > 0) && <small>{[...(merge ? [text.historyView.merge] : []), ...labels].join(" · ")}</small>}
          <strong>{title}</strong>
          <span>{details}</span>
        </div>
      </div>;
    })}
  </div>;
}

export function VersionHistory({ documentPath, assetFolder, text, graph, onGraphChange,
  repositoryBusy, selectedVersionId, onCompare, onReviewChanges }: Props) {
  const ui = text.historyView;
  const [history, setHistory] = useState<VersionHistoryPage>();
  const [request, setRequest] = useState<{ skip: number; snapshot?: string } | null>({ skip: 0 });
  const [error, setError] = useState<string>();
  const [stale, setStale] = useState(false);
  const toolbar = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLButtonElement>(null);
  const latest = history?.versions[0];
  const review = onReviewChanges ?? (latest && (() => onCompare(latest)));
  const count = history?.versions.length ?? 0;
  const loading = request !== null;

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    platform.versionControl.getHistory({ documentPath, assetFolder, graph, limit: 30, skip: request.skip })
      .then(page => {
        if (cancelled) return;
        if (request.skip && request.snapshot !== page.snapshot) {
          setStale(true);
          return;
        }
        setHistory(previous => !previous || !request.skip ? page : {
          ...page,
          versions: [...previous.versions, ...page.versions],
          refs: { ...previous.refs, ...page.refs },
        });
      })
      .catch(reason => { if (!cancelled) setError(String(reason)); })
      .finally(() => { if (!cancelled) setRequest(null); });
    return () => { cancelled = true; };
  }, [documentPath, assetFolder, graph, request]);

  useEffect(() => {
    const target = bottom.current;
    if (!target || !history?.hasMore || loading || error || stale || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      if (target.isConnected && entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        setRequest({ skip: count, snapshot: history.snapshot });
      }
    }, { root: target.closest(".feature-sidebar") });
    observer.observe(target);
    return () => observer.disconnect();
  }, [history, count, loading, error, stale]);

  function loadMore() {
    if (stale) {
      toolbar.current?.closest(".feature-sidebar")?.scrollTo(0, 0);
      setHistory(undefined);
    }
    setRequest(stale ? { skip: 0 } : { skip: count, snapshot: history?.snapshot });
    setError(undefined);
    setStale(false);
  }

  function switchView(showGraph: boolean) {
    if (showGraph === graph) return;
    toolbar.current?.closest(".feature-sidebar")?.scrollTo(0, 0);
    onGraphChange(showGraph);
  }

  return <>
    <div className="history-toolbar" ref={toolbar}>
      <div role="group" aria-label={text.versionHistory}>
        <button type="button" aria-pressed={!graph} onClick={() => switchView(false)}>{ui.list}</button>
        <button type="button" aria-pressed={graph} onClick={() => switchView(true)}>{ui.graph}</button>
      </div>
      {!graph && review && <button type="button" className="version-action"
        disabled={repositoryBusy} onClick={review}>{text.versionUi.review}</button>}
    </div>
    {graph && <p className="history-graph-scope">{ui.graphScope}</p>}
    {history && (count === 0
      ? <p className="version-no-changes">{text.versionHistoryEmpty}</p>
      : graph ? <HistoryGraph history={history} text={text} />
      : <div className="version-history-list">
        {history.versions.map(version => <button type="button" className="version-history-item" key={version.id}
          aria-current={selectedVersionId === version.id ? "true" : undefined}
          onClick={() => onCompare(version)} title={text.versionUi.review + " · " + version.shortId}>
          <strong>{version.message || version.shortId}</strong>
          <small>{[version.shortId, version.authorName, versionTime(version.timestamp)].filter(Boolean).join(" · ")}</small>
        </button>)}
      </div>)}
    <div className="history-footer" role="status">
      {(error || stale) && <p className="version-change-error">{stale ? ui.historyChanged : error}</p>}
      {loading ? text.versionHistoryLoading
        : error || stale || history?.hasMore
          ? <button className="version-action" type="button" ref={bottom} onClick={loadMore}>
            {stale ? text.versionRefresh : error ? ui.retry : ui.older}
          </button>
          : count > 0 && ui.end}
    </div>
  </>;
}
