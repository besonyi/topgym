import { useState } from 'react';
import { Outlet, useOutletContext } from 'react-router';
import { START, type Search, type SearchProps } from './ExerciseSearch';

/** Around the list and the single exercises: the search stays as it was while someone looks at one. */
export function ExerciseArea() {
  const [search, setSearch] = useState<Search>(START);
  return <Outlet context={{ search, onSearch: setSearch } satisfies SearchProps} />;
}

export const useListSearch = () => useOutletContext<SearchProps>();
