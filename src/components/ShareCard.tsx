// Badge-style season summary drawn on a canvas (no external images, so it can be downloaded).
import { leagueName } from '../engine/leagues';
import { compLabel } from '../engine/comps';
import { useEffect, useRef } from 'react';
import { kitFor } from '../data/kits';
import { ordinal } from '../engine/season';
import type { GameState, SeasonSummary } from '../engine/types';
import { seasonLabel } from '../ui/format';
import { DISCLAIMER } from './Layout';

const W = 1080;
const H = 1350;

function picks0(game: GameState): boolean {
  return !!game.draft?.picks.length;
}

function shieldPath(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, h: number) {
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, top);
  ctx.lineTo(cx + w / 2, top);
  ctx.lineTo(cx + w / 2, top + h * 0.55);
  ctx.quadraticCurveTo(cx + w / 2, top + h * 0.85, cx, top + h);
  ctx.quadraticCurveTo(cx - w / 2, top + h * 0.85, cx - w / 2, top + h * 0.55);
  ctx.closePath();
}

function draw(canvas: HTMLCanvasElement, game: GameState, summary: SeasonSummary) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const clubId = summary.clubId ?? game.userClubId;
  const club = game.clubs[clubId];
  const kit = kitFor(clubId, club.shortName);
  const row = summary.table.find((r) => r.clubId === clubId);
  const pts = row?.pts ?? 0;
  const { w, d, l } = summary.record;
  const games = summary.table.length ? (summary.table.length - 1) * 2 : 38;
  const perfect = w === games;
  const invincible = l === 0;
  const font = (size: number, weight = 700) => `${weight} ${size}px Inter, "Segoe UI", system-ui, sans-serif`;

  // background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#13233a');
  bg.addColorStop(1, '#070a10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = perfect ? '#ffd166' : 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // header
  ctx.textAlign = 'center';
  ctx.fillStyle = '#3ddc97';
  ctx.font = font(30, 800);
  ctx.fillText(game.draft ? `PITCHSIDE · DRAFT ${games}-0` : game.mode === 'single' ? `PITCHSIDE · ${games}-0 CHALLENGE` : 'PITCHSIDE · CAREER', W / 2, 92);

  // crest
  const cx = W / 2;
  const top = 130;
  const cw = 300;
  const ch = 360;
  ctx.save();
  shieldPath(ctx, cx, top, cw, ch);
  ctx.fillStyle = kit.primary;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = kit.secondary;
  if (kit.pattern === 'stripes') for (let x = cx - cw / 2 + 38; x < cx + cw / 2; x += 76) ctx.fillRect(x, top, 38, ch);
  if (kit.pattern === 'hoops') for (let y = top + 30; y < top + ch; y += 70) ctx.fillRect(cx - cw / 2, y, cw, 35);
  if (kit.pattern === 'halves') ctx.fillRect(cx, top, cw / 2, ch);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(cx - cw / 2, top + 130, cw, 110);
  ctx.restore();
  shieldPath(ctx, cx, top, cw, ch);
  ctx.lineWidth = 10;
  ctx.strokeStyle = kit.trim;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = font(92, 900);
  ctx.fillText(kit.abbr, cx, top + 222);

  // club + season
  ctx.fillStyle = '#e6edf6';
  ctx.font = font(54, 800);
  ctx.fillText(club.name, cx, 570);
  ctx.fillStyle = '#8796ab';
  ctx.font = font(30, 600);
  ctx.fillText(`${leagueName(summary.league ?? 'GB1')} ${seasonLabel(summary.season)} · finished ${ordinal(summary.userPos)}`, cx, 616);

  // record
  ctx.font = font(150, 900);
  const rec = [`${w}`, '-', `${d}`, '-', `${l}`];
  const colors = ['#3ddc97', '#5c6b80', '#f5b942', '#5c6b80', '#ff5d6c'];
  const widths = rec.map((t) => ctx.measureText(t).width + 12);
  let x = cx - widths.reduce((a, b) => a + b, 0) / 2;
  ctx.textAlign = 'left';
  rec.forEach((t, i) => {
    ctx.fillStyle = colors[i];
    ctx.fillText(t, x, 790);
    x += widths[i];
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e6edf6';
  ctx.font = font(40, 800);
  ctx.fillText(`${pts} points`, cx, 850);
  ctx.font = font(34, 800);
  ctx.fillStyle = perfect ? '#ffd166' : invincible ? '#3ddc97' : '#8796ab';
  ctx.fillText(perfect ? '★ PERFECT SEASON ★' : invincible ? 'INVINCIBLES' : `${w} wins from ${games}`, cx, 902);
  let lineY = 942;
  if (summary.runs && !perfect) {
    ctx.fillStyle = '#c9d4e3';
    ctx.font = font(24, 600);
    ctx.fillText(`Longest runs: ${summary.runs.bestWinRun} wins · ${summary.runs.bestUnbeaten} unbeaten`, cx, lineY);
    lineY += 36;
  }
  if (summary.clStage && !picks0(game)) {
    ctx.fillStyle = '#9fc0ff';
    ctx.font = font(26, 700);
    ctx.fillText(`Champions League: ${summary.clStage}`, cx, lineY);
    lineY += 34;
  }
  for (const c of summary.cups ?? []) {
    if (!c.stage || picks0(game)) continue;
    const domestic = c.comp !== 'uel' && c.comp !== 'uecl' && c.comp !== 'cwc';
    if (domestic && c.winner !== summary.clubId) continue;   // domestic and super cups: only the ones won
    ctx.fillStyle = c.comp === 'uel' ? '#ff9d42' : c.comp === 'uecl' ? '#35d39a' : c.comp === 'fac' ? '#ff5d6c' : c.comp === 'efl' ? '#a78bfa' : c.comp === 'cwc' ? '#4fd1ff' : '#f5c542';
    ctx.font = font(26, 700);
    ctx.fillText(c.winner === summary.clubId ? `★ ${compLabel(c.comp)} winners ★` : `${compLabel(c.comp)}: ${c.stage}`, cx, lineY);
    lineY += 34;
  }

  // XI
  ctx.textAlign = 'left';
  const picks = game.draft?.picks ?? [];
  if (picks.length) {
    ctx.fillStyle = '#b8c4d6';
    ctx.font = font(24, 800);
    ctx.fillText(`DRAFTED XI (${game.draft!.formation})`, 90, 965);
    ctx.font = font(24, 600);
    picks.forEach((p, i) => {
      const col = i < 6 ? 0 : 1;
      const yy = 1008 + (i % 6) * 40;
      const x0 = 90 + col * 470;
      const x1 = x0 + 430;
      const origin = `${kitFor(p.fromId, p.from).abbr} ${p.season.slice(2)}`;
      ctx.textAlign = 'right';
      ctx.fillStyle = '#8796ab';
      ctx.font = font(22, 600);
      ctx.fillText(origin, x1, yy);
      const ow = ctx.measureText(origin).width;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#3ddc97';
      ctx.font = font(24, 800);
      ctx.fillText(String(p.ovr), x0, yy);
      ctx.fillStyle = '#e6edf6';
      ctx.font = font(24, 600);
      let name = p.name;
      const maxW = x1 - ow - 18 - (x0 + 44);
      while (ctx.measureText(name).width > maxW && name.length > 3) name = name.slice(0, -2) + '…';
      ctx.fillText(name, x0 + 44, yy);
    });
  } else {
    ctx.fillStyle = '#b8c4d6';
    ctx.font = font(26, 700);
    const top3 = summary.awards.slice(0, 3);
    top3.forEach((a, i) => {
      const p = game.players[a.pid];
      ctx.fillText(`${a.title}: ${p?.name ?? '—'} (${a.value})`, 90, Math.max(1010, lineY + 36) + i * 46);
    });
  }

  // footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#5c6b80';
  ctx.font = font(18, 500);
  ctx.fillText(DISCLAIMER, cx, H - 52);
}

export function ShareCard({ game, summary }: { game: GameState; summary: SeasonSummary }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) draw(ref.current, game, summary);
  }, [game, summary]);
  const download = () => {
    const c = ref.current;
    if (!c) return;
    const a = document.createElement('a');
    a.download = `pitchside-${seasonLabel(summary.season).replace('/', '-')}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
  };
  return (
    <div className="share-wrap">
      <canvas ref={ref} width={W} height={H} />
      <button className="btn" onClick={download}>Download share card (PNG)</button>
    </div>
  );
}
