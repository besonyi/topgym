import type { ReactNode } from 'react';

/** Plain solid shapes, like the figure of the loops. Always next to a text, so never read out. */
const icon = (shape: ReactNode) =>
  function Icon() {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {shape}
      </svg>
    );
  };

export const HomeIcon = icon(<path d="M12 2.5 2.5 10v11.5h7V15h5v6.5h7V10z" />);

export const ProgramsIcon = icon(
  <path d="M3 4h4v4H3zM10 4h11v4H10zM3 10h4v4H3zM10 10h11v4H10zM3 16h4v4H3zM10 16h11v4H10z" />,
);

export const ExercisesIcon = icon(
  <path d="M1 9.5h2.5v5H1zM4.5 6H9v12H4.5zM9 10.5h6v3H9zM15 6h4.5v12H15zM20.5 9.5H23v5h-2.5z" />,
);

export const SettingsIcon = icon(
  <path d="M2 5.5h8v-2h5v2h7v3h-7v2h-5v-2H2zM2 15.5h3v-2h5v2h12v3H10v2H5v-2H2z" />,
);

export const ProblemIcon = icon(
  <path fillRule="evenodd" d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21M10.5 6h3v7.5h-3zm0 9.5h3v3h-3z" />,
);

export const DoneIcon = icon(
  <path
    fillRule="evenodd"
    d="M12 1.5a10.5 10.5 0 1 0 0 21 10.5 10.5 0 0 0 0-21m5.8 7.2-7.4 7.5-4.2-4.2 1.9-1.9 2.3 2.3L15.900 6.800z"
  />,
);

const line = (d: string) => icon(<path d={d} fill="none" stroke="currentColor" strokeWidth="2.5" />);
export const BackIcon = line('M15 4 7 12l8 8');
export const OpenIcon = line('m9 5 7 7-7 7');
export const MoreIcon = line('m5 9 7 7 7-7');
export const MinusIcon = line('M5 12h14');
export const PlusIcon = line('M5 12h14M12 5v14');
export const UpIcon = line('m5 15 7-7 7 7');
export const DotsIcon = icon(<path d="M4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4z" />);
export const HandleIcon = line('M4 8h16M4 16h16');
