"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight } from "lucide-react";

import { API_URL } from "../lib/api";

type GiveawayStatus = {
  enabled: boolean;
  prize_amount: number;
  draw_id: string | null;
  draw_at: string | null;
  opens_at: string | null;
  already_entered: boolean;
  entries_open: boolean;
  can_enter: boolean;
  reward_validity_days: number;
  server_time: string;
};

type GiveawayReward = {
  reward_id: string;
  draw_id: string;
  reward_amount: number;
  status: string;
  earned_at: string;
  expires_at: string;
};

type LuckyFridayProps = {
  passengerId: string | number;
  token: string;
  firstName: string;
  apiBase?: string;
};

export default function LuckyFriday({
  passengerId,
  token,
  firstName,
  apiBase = API_URL
}: LuckyFridayProps) {
  const [competition, setCompetition] = useState<GiveawayStatus | null>(null);
  const [rewards, setRewards] = useState<GiveawayReward[]>([]);
  const [serverOffset, setServerOffset] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token || !passengerId) return;

    const controller = new AbortController();
    let active = true;
    let refreshing = false;

    async function refresh() {
      if (refreshing || !active) return;
      refreshing = true;

      try {
        const headers = {
          Authorization: `Bearer ${token}`
        };

        const response = await fetch(
          `${apiBase}/giveaway/status`,
          {
            headers,
            cache: "no-store",
            signal: controller.signal
          }
        );

        if (!response.ok) {
          throw new Error("Unable to load competition.");
        }

        const status: GiveawayStatus = await response.json();

        if (!active) return;

        setCompetition(current => {
          if (
            status.enabled &&
            status.draw_id &&
            current?.draw_id === status.draw_id &&
            current.already_entered
          ) {
            return {
              ...status,
              already_entered: true,
              can_enter: false
            };
          }

          return status;
        });
        setServerOffset(Date.parse(status.server_time) - Date.now());

        if (!status.enabled) {
          setRewards([]);
          setError("");
          return;
        }

        const rewardResponse = await fetch(
          `${apiBase}/giveaway/rewards`,
          {
            headers,
            cache: "no-store",
            signal: controller.signal
          }
        );

        if (!rewardResponse.ok) {
          throw new Error("Unable to load rewards.");
        }

        const rewardData = await rewardResponse.json();

        if (!active) return;

        setRewards(
          Array.isArray(rewardData.rewards)
            ? rewardData.rewards
            : []
        );

        setError("");

      } catch (err) {
        if (active && !controller.signal.aborted) {
          setError("Competition temporarily unavailable.");
        }
      } finally {
        refreshing = false;
        if (active) setLoading(false);
      }
    }

    setLoading(true);
    setCompetition(null);
    setRewards([]);

    void refresh();

    const timer = setInterval(refresh, 30000);

    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
    };
  }, [token, passengerId, apiBase]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => clearInterval(timer);
  }, []);

  const [stage, setStage] = useState("open");
  const [collapsed, setCollapsed] = useState(false);
  const serverNow = now + serverOffset;

  const isChristmasSeason =
    new Intl.DateTimeFormat("en-ZA", {
      month: "numeric",
      timeZone: "Africa/Johannesburg"
    }).format(new Date(serverNow)) === "12";

  const seasonalBackground = isChristmasSeason
    ? "radial-gradient(ellipse at 90% 30%, #f04435, transparent 65%), linear-gradient(125deg, #850d26, #bf1529 60%, #df3026)"
    : "linear-gradient(125deg, #263448, #40516a 60%, #ef6849)";

  const seasonalWinnerBackground = isChristmasSeason
    ? "radial-gradient(ellipse at 50% 35%, #e43b37, #b30c28 55%, #730c24)"
    : "radial-gradient(ellipse at 50% 35%, #526781, #263448 65%, #192332)";

  const seasonalTagline = isChristmasSeason
    ? "Your wallet deserves a Christmas break too."
    : "Your wallet deserves a weekend too.";

  const seconds = competition?.draw_at
    ? Math.max(
        0,
        Math.floor(
          (Date.parse(competition.draw_at) - serverNow) / 1000
        )
      )
    : 0;

  const drawDateLabel = competition?.draw_at
    ? new Intl.DateTimeFormat("en-ZA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Africa/Johannesburg"
      }).format(new Date(competition.draw_at))
    : "Next draw being prepared";
  const [celebration, setCelebration] = useState(0);



  useEffect(() => {
    if (stage !== "entered") return;
    const timer = setTimeout(() => setCollapsed(true), 2200);
    return () => clearTimeout(timer);
  }, [stage]);

  async function enterCompetition() {
    if (
      !token ||
      entering ||
      !competition?.enabled ||
      !competition.can_enter ||
      seconds <= 0
    ) return;

    setEntering(true);
    setError("");

    try {
      const response = await fetch(`${apiBase}/giveaway/enter`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({})
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(
          data.error || data.message || "Unable to enter the draw."
        );
      }

      setCompetition(current =>
        current ? {
          ...current,
          already_entered: true,
          can_enter: false
        } : current
      );

      celebrate("entered");

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to enter. Please try again."
      );
    } finally {
      setEntering(false);
    }
  }

  useEffect(() => {
    if (!competition?.enabled || !competition.draw_id) return;

    setStage(competition.already_entered ? "entered" : "open");
    setCollapsed(competition.already_entered);
    setCelebration(0);

  }, [competition?.draw_id, passengerId]);

  useEffect(() => {
    if (!competition?.enabled) return;

    if (competition.already_entered) {
      setStage(current =>
        current === "winner" ? current : "entered"
      );
    }
  }, [competition?.already_entered, competition?.enabled]);



  const [dismissedRewardIds, setDismissedRewardIds] =
    useState<string[]>([]);

  const [dismissalsLoaded, setDismissalsLoaded] =
    useState(false);

  const dismissalKey =
    `routex-giveaway-dismissed-${passengerId}`;

  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem(dismissalKey) || "[]"
      );

      setDismissedRewardIds(
        Array.isArray(saved) ? saved : []
      );
    } catch {
      setDismissedRewardIds([]);
    }

    setDismissalsLoaded(true);
  }, [dismissalKey]);

  const winningReward = rewards
    .filter(reward =>
      reward.status === "available" &&
      Date.parse(reward.expires_at) > serverNow &&
      !dismissedRewardIds.includes(reward.reward_id)
    )
    .sort((a, b) =>
      Date.parse(a.expires_at) - Date.parse(b.expires_at)
    )[0];

  const showWinner = Boolean(
    competition?.enabled &&
    dismissalsLoaded &&
    winningReward &&
    !dismissedRewardIds.includes(winningReward.reward_id)
  );

  const [winnerCelebration, setWinnerCelebration] = useState(0);

  const visibleRewardId = showWinner
    ? winningReward?.reward_id
    : null;

  useEffect(() => {
    if (!visibleRewardId) return;

    setWinnerCelebration(n => n + 1);
  }, [visibleRewardId]);

  function dismissWinner() {
    if (!winningReward) return;

    const updated = [
      ...dismissedRewardIds,
      winningReward.reward_id
    ];

    setDismissedRewardIds(updated);

    try {
      localStorage.setItem(
        dismissalKey,
        JSON.stringify(updated)
      );
    } catch {
      // Dismissal remains effective for this session.
    }
  }

  function formatPrize(amount?: number) {
    return `R${Number(amount || 0).toLocaleString("en-ZA", {
      maximumFractionDigits: 2
    })}`;
  }

  const rewardExpiryLabel = winningReward
    ? new Intl.DateTimeFormat("en-ZA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
        timeZone: "Africa/Johannesburg"
      }).format(new Date(winningReward.expires_at))
    : "";

  function celebrate(nextStage: string) {
    setCollapsed(false);
    setStage(nextStage);
    setCelebration(n => n + 1);
  }

  const countdown = `${Math.floor(seconds / 86400)}d ${Math.floor(seconds / 3600) % 24}h ${Math.floor(seconds / 60) % 60}m ${seconds % 60}s`;

  if (!token || loading || !competition?.enabled) {
    return null;
  }

  return (
    <div className="mt-5 space-y-4">
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
          {error}
        </p>
      )}
      <style>{`
        @keyframes giftFloat {
          0%,100% { transform: translateY(0) rotate(-4deg); }
          50% { transform: translateY(-8px) rotate(4deg); }
        }
        @keyframes twinkle {
          0%,100% { opacity: .2; }
          50% { opacity: 1; }
        }
        @keyframes confetti {
          from { transform: translate(0,0) rotate(0); opacity:1; }
          to { transform: translate(var(--x),var(--y)) rotate(460deg); opacity:0; }
        }
        .gift-float { animation: giftFloat 3s ease-in-out infinite; }
        .gift-star { animation: twinkle 2.5s ease-in-out infinite; }
        @media(prefers-reduced-motion:reduce) {
          .gift-float,.gift-star,.gift-confetti { animation:none!important; }
          .gift-confetti { display:none; }
        }
      `}</style>

          {showWinner ? (
            <section style={{ background: seasonalWinnerBackground }} className="relative overflow-hidden rounded-[25px] px-5 py-6 text-center text-[#fff8e9] shadow-lg">

              <button
                type="button"
                aria-label="Close reward"
                onClick={dismissWinner}
                className="absolute right-3 top-3 z-20 grid h-8 w-8 place-items-center rounded-full bg-black/20 text-xl text-white">
                {"\u00D7"}
              </button>

              <div className="pointer-events-none absolute inset-0">
                {Array.from({length: 35}, (_,i) => (
                  <span key={i}
                    className="gift-star absolute text-[#ffdf86]"
                    style={{
                      left: `${i * 37 % 100}%`,
                      top: `${i * 23 % 100}%`,
                      fontSize: `${7 + i % 13}px`,
                      animationDelay: `${i * .17}s`
                    }}>
                    {i % 3 === 0 ? "\u2726" : "\u00b7"}
                  </span>
                ))}
              </div>

              <svg style={{ display: isChristmasSeason ? undefined : "none" }} viewBox="0 0 360 85"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-x-0 top-0 h-[85px] w-full">
                <path d="M0 0Q45 48 110 0M250 0Q315 48 360 0"
                  stroke="#eac46d" fill="none" strokeWidth="1.5"/>
                <g fill="#ffdc75">
                  <circle cx="20" cy="17" r="3"/>
                  <circle cx="46" cy="25" r="3"/>
                  <circle cx="74" cy="20" r="3"/>
                  <circle cx="285" cy="20" r="3"/>
                  <circle cx="314" cy="25" r="3"/>
                  <circle cx="340" cy="17" r="3"/>
                </g>
                <path d="M38 0V38M322 0V45" stroke="#f6d481"/>
                <circle cx="38" cy="49" r="12" fill="#e7b83e"/>
                <circle cx="322" cy="57" r="14" fill="#e7b83e"/>
                <path d="M27 49Q38 40 49 49M309 57Q322 46 335 57"
                  stroke="#fff0b0" strokeWidth="3" fill="none"/>
              </svg>

              <div className="relative">
                <p className="mt-2 text-[10px] font-bold tracking-[.18em] text-[#ffdc80]">
                  {isChristmasSeason ? "CHRISTMAS WINNER" : "FRIDAY WINNER"}
                </p>

                <svg viewBox="0 0 200 155"
                  className="gift-float mx-auto mt-3 h-[140px] w-[180px]">
                  <defs>
                    <linearGradient id="winnerGold">
                      <stop stopColor="#fff0a1"/>
                      <stop offset=".5" stopColor="#ffd34b"/>
                      <stop offset="1" stopColor="#df991a"/>
                    </linearGradient>
                    <linearGradient id="winnerRed">
                      <stop stopColor="#ff6660"/>
                      <stop offset="1" stopColor="#a7132d"/>
                    </linearGradient>
                  </defs>

                  <g fill="#ffe39b">
                    <path d="M99 5l4 13 13 4-13 4-4 13-4-13-13-4 13-4Z"/>
                    <path d="M32 25l3 9 9 3-9 3-3 9-3-9-9-3 9-3Z"/>
                    <path d="M164 9l3 9 9 3-9 3-3 9-3-9-9-3 9-3Z"/>
                  </g>

                  <path d="M60 80L45 20M100 80V35M140 80L160 30"
                    stroke="#ffda70" strokeWidth="8" opacity=".15"/>

                  <ellipse cx="100" cy="145" rx="65" ry="7"
                    fill="#660a20" opacity=".5"/>

                  <rect x="40" y="79" width="120" height="61"
                    rx="8" fill="url(#winnerGold)"/>

                  <path d="M86 79H113V140H86Z" fill="url(#winnerRed)"/>
                  <ellipse cx="100" cy="80" rx="59" ry="9" fill="#8b1425"/>

                  <g transform="translate(18,-23) rotate(13,100,55)">
                    <path d="M100 60C50 55 49 15 76 30Q100 40 100 60M100 60C150 55 151 15 124 30Q100 40 100 60"
                      fill="none" stroke="#ffdb67"
                      strokeWidth="10" strokeLinecap="round"/>
                    <rect x="31" y="57" width="138" height="23"
                      rx="6" fill="url(#winnerGold)"/>
                    <path d="M86 57H113V80H86Z" fill="url(#winnerRed)"/>
                  </g>
                </svg>

                <h2 className="mt-2 text-[29px] font-extrabold leading-tight tracking-tight">
                  Congratulations, {firstName}!
                </h2>

                <p className="mt-2 text-[13px] text-[#ffe4c4]">
                  Well, well, well... look who's riding lucky today! 🎉
                </p>

                <div className="mx-auto my-5 max-w-[290px] rounded-[18px] border border-[#ffd66d88] bg-[#650b253b] p-4">
                  <p className="text-[10px] font-bold tracking-[.2em] text-[#ffdb76]">
                    YOU WON
                  </p>
                  <p className="text-[76px] font-black leading-tight tracking-[-.06em] text-[#ffda65]">
                    {formatPrize(winningReward?.reward_amount)}
                  </p>
                  <p className="text-[13px]">
                    Towards your next RouteX ride
                  </p>
                </div>

                <p className="text-xs text-[#ffe5b2]">
                  Your reward is valid until {rewardExpiryLabel}.
                </p>

                <button
                  type="button"
                  onClick={() => window.location.assign("/bookings")}
                  className="mt-5 w-full rounded-[14px] bg-gradient-to-b from-[#ffeaa0] to-[#ffc43e] py-3.5 text-sm font-bold text-[#80132a] shadow-[0_4px_0_#b37d18]">
                  Let's ride! 🚗
                </button>

                <p className="mt-4 text-[10px] text-[#ffe5b2]">
                  Cannot be combined with other discounts or rewards.
                </p>
              </div>

              {winnerCelebration > 0 && (
                <div key={winnerCelebration}
                  className="pointer-events-none absolute inset-0">
                  {Array.from({length: 80}, (_,i) => (
                    <span key={i}
                      className="gift-confetti absolute left-1/2 top-[30%] h-[10px] w-[6px]"
                      style={{
                        background: ["#ffdb65","#fff8e7","#ff826a","#e8b22b"][i % 4],
                        "--x": `${(i * 71 % 600) - 300}px`,
                        "--y": `${(i * 43 % 600) - 150}px`,
                        animation: "confetti 2.8s ease-out forwards"
                      } as React.CSSProperties}/>
                  ))}
                </div>
              )}
            </section>
          ) : null}
          {collapsed ? (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              style={{ background: seasonalBackground }} className="flex w-full items-center gap-3 rounded-[20px] px-4 py-4 text-left text-white shadow-md">
              <span className="text-3xl">{"\uD83C\uDF81"}</span>
              <span className="min-w-0 flex-1">
                <strong className="block text-sm text-[#ffdb65]">
                  Fridays Just Got Luckier!
                </strong>
                <span className="mt-1 block text-xs">
                  {stage === "entered"
                    ? "Fingers crossed! You're in the draw. 🤞"
                    : `Win a ${formatPrize(competition?.prize_amount)} ride reward`}
                </span>
              </span>
              <ChevronRight size={19}/>
            </button>
          ) : (
          <section style={{ background: seasonalBackground }} className="relative overflow-hidden rounded-[25px] p-5 text-[#fff8e7] shadow-[0_8px_20px_#9c132b33]">

            <button
              type="button"
              aria-label="Close Fridays Just Got Luckier!"
              onClick={() => setCollapsed(true)}
              className="absolute right-3 top-3 z-20 grid h-8 w-8 place-items-center rounded-full bg-black/20 text-xl text-white hover:bg-black/40">
              {"\u00D7"}
            </button>

            <div className="pointer-events-none absolute inset-0">
              {Array.from({length: 25}, (_,i) => (
                <span key={i}
                  className="gift-star absolute text-[#ffdf86]"
                  style={{
                    left: `${(i * 37 + 9) % 100}%`,
                    top: `${(i * 23 + 5) % 100}%`,
                    fontSize: `${8 + i % 13}px`,
                    animationDelay: `${i * .17}s`
                  }}>
                  {i % 3 === 0 ? "\u2726" : "\u00b7"}
                </span>
              ))}
            </div>

            <div className="relative flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold tracking-[.13em] text-[#ffdb76]">
                  {isChristmasSeason ? "CHRISTMAS EDITION" : "ROUTEX WEEKLY GIVEAWAY"}
                </p>

                <h2 className="mt-2 text-[27px] font-extrabold leading-tight tracking-tight">
                  Fridays Just Got Luckier!
                </h2>

                <p className="mt-1 text-[13px]">
                  {stage === "winner"
                    ? "Congratulations! You won"
                    : seasonalTagline}
                </p>

                <p className="text-[58px] font-black leading-tight tracking-[-.06em] text-[#ffdb65]">
                  WIN {formatPrize(competition?.prize_amount)}
                </p>

                <p className="text-xs">
                  towards your next RouteX ride
                </p>
              </div>

              <svg viewBox="0 0 160 175" className="gift-float w-[140px] max-w-[40%] shrink-0">
                <defs>
                  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
                    <stop stopColor="#fff19a"/>
                    <stop offset=".5" stopColor="#ffcf42"/>
                    <stop offset="1" stopColor="#e9a31d"/>
                  </linearGradient>
                  <linearGradient id="red">
                    <stop stopColor="#f74b49"/>
                    <stop offset="1" stopColor="#a30d27"/>
                  </linearGradient>
                </defs>

                <ellipse cx="80" cy="160" rx="60" ry="9" fill="#67051c" opacity=".4"/>

                <rect x="21" y="74" width="118" height="76" rx="8" fill="url(#gold)"/>
                <path d="M110 74H139V142Q139 150 131 150H110Z" fill="#d89612" opacity=".45"/>
                <path d="M67 74H93V150H67Z" fill="url(#red)"/>

                <g style={{
                  transform: stage === "winner"
                    ? "translate(12px,-22px) rotate(8deg)"
                    : "translate(0,0)",
                  transition: "transform .5s ease"
                }}>
                  <path d="M80 49C18 40 29 0 57 15Q80 29 80 49M80 49C142 40 131 0 103 15Q80 29 80 49"
                    fill="none" stroke="#ffda60" strokeWidth="12" strokeLinecap="round"/>
                  <rect x="10" y="45" width="140" height="29" rx="7" fill="url(#gold)"/>
                  <path d="M67 45H93V74H67Z" fill="url(#red)"/>
                </g>
              </svg>
            </div>

            <div className="relative mt-4 flex items-center justify-between gap-3 border-t border-dashed border-[#ffdc6570] pt-4">
              <div>
                <p className="text-[10px] font-semibold text-[#ffd98a]">
                  NEXT LUCKY DRAW
                </p>
                <p className="mt-1 text-[13px] font-semibold">
                  {drawDateLabel}
                </p>
                {stage !== "winner" && (
                  <p className="mt-1 text-xs font-medium tabular-nums text-[#ffdf8a]">
                    {countdown}
                  </p>
                )}
              </div>

              <button
                disabled={stage !== "open" || entering || loading || !competition?.can_enter || seconds <= 0}
                onClick={() => void enterCompetition()}
                className="flex shrink-0 items-center gap-2 rounded-[13px] bg-gradient-to-b from-[#ffe887] to-[#ffc63b] px-4 py-3 text-xs font-bold text-[#781026] shadow-[0_4px_0_#b77d16]">
                {stage === "entered" && <CheckCircle2 size={16}/>}
                {entering ? "Entering..." : stage === "open" ? "I'm feeling lucky! 🍀" :
                 stage === "entered" ? "You are entered!" :
                 "Reward available"}
              </button>
            </div>

            <p className="relative mt-4 text-[11px] text-[#ffe8b5]">
              {stage === "open"
                ? "Go on, tap it. Your wallet said it's okay. 😂"
                : stage === "entered"
                ? "You're in! Now cross your fingers, toes and whatever else you can. 😂"
                : "The next draw is coming soon!"}
            </p>

            {celebration > 0 && (
              <div key={celebration} className="pointer-events-none absolute inset-0">
                {Array.from({length: 65}, (_,i) => (
                  <span key={i}
                    className="gift-confetti absolute left-1/2 top-[40%] h-[10px] w-[6px]"
                    style={{
                      background: ["#ffdb65","#fff8e7","#ff826a","#e8b22b"][i % 4],
                      "--x": `${(i * 71 % 500) - 250}px`,
                      "--y": `${(i * 43 % 400) - 200}px`,
                      animation: "confetti 1.6s ease-out forwards"
                    } as React.CSSProperties}/>
                ))}
              </div>
            )}
          </section>
          )}

    </div>
  );
}