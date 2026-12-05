import "./plugins-page.css";

const members = ["Claude", "Codex", "Neon"];

export function PluginsPage() {
  return (
    <div className="constella-plugins">
      <h1>插件</h1>
      <p>
        给每个 AI 分配各自的插件：前端 AI 只装前端插件，后端 AI
        只装后端插件。插件少了，AI 选得更准，也更省 token。
      </p>
      <span className="constella-plugins-badge">即将推出</span>
      <ul className="constella-plugins-members">
        {members.map((member) => (
          <li key={member}>
            <h2>{member}</h2>
            <div className="constella-plugins-slot">还没有插件</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
