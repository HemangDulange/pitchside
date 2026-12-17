// Text commentary from match events. Varied templates with real player names.
import type { Rng } from './rng';
import type { MatchEventType } from './types';

export interface CommentaryCtx {
  team: string;      // side the event belongs to
  opp: string;
  p?: string;        // main player
  a?: string;        // second player (assister / player coming on)
  gk?: string;       // opposing keeper
  score?: string;    // e.g. "2-1"
  xg?: number;
  weeks?: number;
  injury?: string;
  minute?: number;
  home?: string;
  away?: string;
  agg?: string;
}

const T: Partial<Record<MatchEventType | 'goalSolo', string[]>> = {
  kickoff: [
    "We're under way! {home} get us started against {away}.",
    "The referee blows the whistle and {home} v {away} is up and running.",
    "Kick-off. {home} and {away}, ninety minutes to settle it.",
  ],
  halftime: [
    "Half-time. It's {score} at the break.",
    "The referee brings the first half to a close: {score}.",
    "That's the interval. {score}, and plenty for both managers to think about.",
  ],
  secondhalf: [
    "The second half is under way.",
    "We go again. {away} get the second half started.",
    "Back out for the second period, still {score}.",
  ],
  fulltime: [
    "Full-time! It finishes {score}{agg}.",
    "The final whistle goes: {score}{agg}.",
    "That's it, all over. {score} the final score{agg}.",
  ],
  etbreak: [
    "Ninety minutes can't separate them: {score}{agg}. Extra time!",
    "Level after ninety minutes{agg}. We're going to extra time.",
  ],
  extratime: [
    "Extra time is under way.",
    "Thirty more minutes. Who has anything left in the legs?",
  ],
  penalties: [
    "Still level after 120 minutes{agg}. It's going to penalties!",
    "Nothing to separate them. A penalty shoot-out will decide it.",
  ],
  penscore: [
    "{p} steps up... and scores.",
    "{p} sends {gk} the wrong way.",
    "{p} smashes it into the top corner.",
  ],
  penmiss: [
    "{p} steps up... saved by {gk}!",
    "{p} blazes it over the bar!",
    "{p} hits the post!",
  ],
  goal: [
    "GOAL! {p} finishes it off for {team}! {score}.",
    "GOAL! {a} picks out {p}, and the finish is clinical. {score}.",
    "GOAL! {p} drills it past {gk}! {team} score. {score}.",
    "GOAL! Brilliant from {p}, curled into the far corner. {score}.",
    "GOAL! {a} with the assist, {p} with the finish. {score}.",
    "GOAL! {p} reacts first in the box and pokes it home! {score}.",
    "GOAL! What a hit from {p}! {gk} had no chance. {score}.",
  ],
  goalSolo: [
    "GOAL! {p} does it all on his own and slots it in! {score}.",
    "GOAL! {p} picks up a loose ball and smashes it home! {score}.",
    "GOAL! {p} from the spot-kick, sends {gk} the wrong way. {score}.",
  ],
  save: [
    "{p} tests {gk}, who gets down well to save.",
    "Good stop! {gk} keeps out {p}'s effort.",
    "{p} fires at goal, straight into the arms of {gk}.",
    "{gk} tips {p}'s shot round the post.",
    "Strong hands from {gk} to deny {p}.",
  ],
  miss: [
    "{p} shoots from distance, well over the bar.",
    "{p} drags his effort wide.",
    "Half a chance for {p}, but the shot is blocked.",
    "{p} snatches at it and it flies off target.",
    "{team} work it to {p}, whose shot skews wide.",
  ],
  bigmiss: [
    "What a chance! {p} is clean through but puts it wide!",
    "{p} has to score there! The ball is somehow kept out.",
    "Huge miss! {p} heads over from six yards.",
    "{p} one-on-one with {gk}... and {gk} wins it!",
  ],
  woodwork: [
    "Off the post! {p} so nearly scores for {team}.",
    "{p} rattles the crossbar!",
    "The woodwork denies {p}!",
  ],
  yellow: [
    "Yellow card for {p} after a cynical foul.",
    "{p} goes into the book for a late challenge.",
    "The referee shows {p} a yellow card.",
    "{p} is booked for dissent.",
  ],
  secondyellow: [
    "Second yellow! {p} is sent off and {team} are down to ten.",
    "{p} sees a second yellow, and then the red. {team} are a man down.",
  ],
  red: [
    "RED CARD! {p} is sent off for a dangerous tackle!",
    "Straight red for {p}! {team} will have to cope with ten men.",
  ],
  injury: [
    "{p} is down and needs treatment, it looks like a {injury}. He can't continue.",
    "Bad news for {team}: {p} limps off with a {injury}.",
    "{p} pulls up holding his leg. Suspected {injury}.",
  ],
  sub: [
    "Substitution for {team}: {a} comes on for {p}.",
    "{team} make a change, {p} off, {a} on.",
    "{a} replaces {p} for {team}.",
  ],
  tactic: [
    "{team} change approach: {p}.",
    "A tactical tweak from the {team} bench: {p}.",
  ],
  possession: [
    "{team} keep the ball patiently, {p} dictating the tempo.",
    "{p} sprays a pass out wide as {team} probe.",
    "{team} enjoying a spell of possession.",
    "Neat passing from {team}, {p} at the heart of it.",
    "{opp} sit deep and let {team} have the ball.",
    "{p} drives forward for {team}.",
    "A scrappy period in midfield, neither side able to keep it.",
  ],
  turnover: [
    "{team} press high and win it back. {p} pounces!",
    "Great pressing from {team}, and {p} steals the ball in the final third.",
  ],
};

function fill(t: string, c: CommentaryCtx): string {
  return t
    .replace(/\{team\}/g, c.team)
    .replace(/\{opp\}/g, c.opp)
    .replace(/\{p\}/g, c.p ?? '')
    .replace(/\{a\}/g, c.a ?? '')
    .replace(/\{gk\}/g, c.gk ?? 'the keeper')
    .replace(/\{score\}/g, c.score ?? '')
    .replace(/\{injury\}/g, c.injury ?? 'knock')
    .replace(/\{home\}/g, c.home ?? '')
    .replace(/\{away\}/g, c.away ?? '')
    .replace(/\{agg\}/g, c.agg ?? '');
}

export function commentaryLine(type: MatchEventType, ctx: CommentaryCtx, rng: Rng): string {
  let key: string = type;
  if (type === 'goal' && !ctx.a) key = 'goalSolo';
  const list = (T as Record<string, string[]>)[key];
  if (!list || list.length === 0) return '';
  return fill(rng.pick(list), ctx);
}

export function formatMinute(minute: number, extra: number): string {
  return extra > 0 ? `${minute}+${extra}'` : `${minute}'`;
}
