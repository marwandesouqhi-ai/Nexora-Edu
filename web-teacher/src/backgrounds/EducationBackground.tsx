import placement from './placement-390.json';

export type EducationScreen = keyof typeof placement.marks;

const [BASE_WIDTH] = placement.viewport;

/**
 * Decorative education marks behind a page. Its parent becomes the stacking context (see .edu-bg in
 * index.css), so the marks always paint under the content and never receive pointer events.
 * Horizontal positions are a share of the page width: identical to the design at 390px, spread out on
 * wider screens. Sizes and vertical positions never change.
 */
export function EducationBackground({ screen }: { screen: EducationScreen }) {
  const heroEnd = placement.heroEndsAt[screen];
  const softQuiet = screen === 'login' || screen === 'profile' || screen === 'messages';

  return (
    <div className="edu-bg" aria-hidden="true">
      <svg className="edu-bg__art" focusable="false">
        {placement.marks[screen].map((mark, index) => {
          const quiet = mark.y > heroEnd + 36;
          const neutral = index % 4 === 2;
          const fade = neutral ? 0.78 : 1;
          const half = mark.size / 2;
          return (
            <svg
              key={index}
              x={`${((mark.x + half) / BASE_WIDTH) * 100}%`}
              y={mark.y + half}
              overflow="visible"
              className={neutral ? 'edu-bg__mark edu-bg__mark--neutral' : 'edu-bg__mark'}
              style={
                {
                  '--edu-light': (quiet ? (softQuiet ? 0.22 : 0.12) : 0.31) * fade,
                  '--edu-dark': (quiet ? (softQuiet ? 0.29 : 0.18) : 0.39) * fade,
                } as React.CSSProperties
              }
            >
              <use
                href={`/edu-backgrounds/education-symbols.svg#edu-${mark.name}`}
                x={-half}
                y={-half}
                width={mark.size}
                height={mark.size}
                transform={`rotate(${mark.rotate})`}
                fill="none"
                // The sprite scales with the mark, so divide by the scale to keep one line weight on screen.
                strokeWidth={((mark.size >= 60 ? 1.8 : 1.35) * 24) / mark.size}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          );
        })}
      </svg>
    </div>
  );
}
