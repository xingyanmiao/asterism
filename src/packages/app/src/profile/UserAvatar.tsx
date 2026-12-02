import { useEffect, useState } from "react";
import { nicknameInitial } from "./avatar";

export interface UserAvatarProps {
  nickname: string;
  avatarDataUrl: string | null;
  size?: number;
  className?: string;
  decorative?: boolean;
}

export function UserAvatar({
  nickname,
  avatarDataUrl,
  size = 32,
  className,
  decorative = true,
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarDataUrl]);

  const showImage = Boolean(avatarDataUrl) && !imgFailed;
  const initial = nicknameInitial(nickname);
  const fontSize = Math.max(11, Math.round(size * 0.44));

  return (
    <span
      className={className}
      data-has-image={showImage ? "true" : "false"}
      aria-hidden={decorative ? "true" : undefined}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: "999px",
        display: "inline-grid",
        placeItems: "center",
        overflow: "hidden",
        flexShrink: 0,
        fontSize: `${fontSize}px`,
        fontWeight: 600,
        lineHeight: 1,
        color: "#ffffff",
        background: showImage
          ? "transparent"
          : "linear-gradient(135deg, #4f5bd5 0%, #7c3aed 100%)",
        boxShadow: showImage
          ? undefined
          : "inset 0 1px 0 rgba(255, 255, 255, 0.24)",
        userSelect: "none",
      }}
    >
      {showImage && avatarDataUrl ? (
        <img
          src={avatarDataUrl}
          alt={decorative ? "" : `${nickname}的头像`}
          onError={() => setImgFailed(true)}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            display: "block",
          }}
        />
      ) : (
        initial
      )}
    </span>
  );
}
