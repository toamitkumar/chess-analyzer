const NAMES: Record<string, string> = {
  allowed_mate: 'Allowed a forced mate',
  gave_up_mate: 'Gave up a forced mate',
  lost_material: 'Lost material',
  missed_material: 'Missed a win of material',
  no_clear_cause: 'No clear cause'
};

/** What a poor move cost. Games analysed before the causes existed have other labels, which say nothing reliable. */
export const causeName = (cause: string) => NAMES[cause] ?? 'Not known, upload the game again';
