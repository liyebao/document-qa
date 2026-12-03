// 回答加载指示：小鱼摆尾 + 气泡逐个上浮，替代传统的三点闪烁。
export function FishLoader() {
  return (
    <svg
      viewBox="0 0 56 30"
      aria-hidden="true"
      className="fish-loader h-7 w-12 shrink-0 text-accent"
    >
      <g className="fish-body">
        <path
          d="M6 18 Q12 9 22 11 Q29 12 33 18 Q29 24 22 25 Q12 27 6 18 Z"
          fill="currentColor"
        />
        <path
          d="M33 18 L42 11 L40 18 L42 25 Z"
          fill="currentColor"
          className="fish-tail"
        />
        <circle cx="12.5" cy="16" r="1.4" fill="#fff" />
      </g>
      <circle className="bubble b1" cx="7" cy="11" r="1.6" />
      <circle className="bubble b2" cx="5" cy="7" r="2.2" />
      <circle className="bubble b3" cx="7" cy="3.5" r="1.2" />
    </svg>
  );
}
