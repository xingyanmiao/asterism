// An unopened envelope breaking into small pieces that drift away from the
// HUD and fade, the side farthest from the HUD first.
import { motion } from "motion/react";
import type { ReactNode } from "react";
import {
  envelopeShards,
  SHARD_DURATION,
  shatterLength,
} from "../constella-envelope-shards";
import type { HUDRect } from "../geometry";
import type { HUDEdge } from "../model";

export function EnvelopeShards({
  rect,
  edge,
  reduceMotion,
  glyph,
  onDone,
}: {
  rect: HUDRect;
  edge: HUDEdge;
  reduceMotion: boolean;
  glyph: ReactNode;
  onDone: () => void;
}) {
  const frame = {
    position: "absolute",
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
    zIndex: 4,
    pointerEvents: "none",
  } as const;
  if (reduceMotion)
    return (
      <motion.div
        aria-hidden="true"
        style={frame}
        initial={{ opacity: 1 }}
        animate={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        onAnimationComplete={onDone}
      >
        {glyph}
      </motion.div>
    );
  const shards = envelopeShards(edge);
  const last = shatterLength();
  return (
    <div aria-hidden="true" style={frame}>
      {shards.map((shard) => (
        <motion.div
          key={`${shard.row}-${shard.column}`}
          style={{ position: "absolute", inset: 0, clipPath: shard.clip }}
          initial={{ x: 0, y: 0, rotate: 0, opacity: 1, scale: 1 }}
          animate={{
            x: shard.dx,
            y: shard.dy,
            rotate: shard.rotate,
            opacity: 0,
            scale: 0.7,
          }}
          transition={{
            delay: shard.delay,
            duration: SHARD_DURATION,
            ease: [0.4, 0, 0.7, 1],
          }}
          onAnimationComplete={
            shard.delay + SHARD_DURATION >= last - 0.03 ? onDone : undefined
          }
        >
          {glyph}
        </motion.div>
      ))}
    </div>
  );
}
