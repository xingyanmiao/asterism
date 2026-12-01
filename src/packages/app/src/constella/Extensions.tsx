import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

interface Discovery {
  defaultSupervisor: "Claude" | "Codex";
  agents: {
    name: string;
    path: string | null;
    version: string | null;
  }[];
}

export function Extensions() {
  const [discovery, setDiscovery] = useState<Discovery>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    void invoke<Discovery>("constella_discover_agents").then(
      (result) => {
        if (!disposed) setDiscovery(result);
      },
      () => {
        if (!disposed) setFailed(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, []);

  return (
    <main className="constella-extensions">
      <h1>已发现的本机 Agent</h1>
      {discovery ? (
        <>
          <p>
            默认主管：
            {discovery.defaultSupervisor === "Claude"
              ? "Claude（已检测到）"
              : "Codex（未检测到 Claude）"}
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">路径</th>
                <th scope="col">版本</th>
                <th scope="col">状态</th>
              </tr>
            </thead>
            <tbody>
              {discovery.agents.map(({ name, path, version }) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{path ? <code>{path}</code> : "—"}</td>
                  <td>{version ?? (path ? "无法获取" : "—")}</td>
                  <td>{path ? "已检测到" : "未检测到"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : failed ? (
        <p role="alert">暂时无法检测本机 Agent。</p>
      ) : (
        <p role="status">正在检测本机 Agent…</p>
      )}
    </main>
  );
}
