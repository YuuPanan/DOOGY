// Bundled reading material has no remote links, video, review claims or user progress.
const entries = [
  {
    id: 'demo-lesson-field-notes', kind: 'lesson', category: 'behavior', title: 'Read a moment in context',
    summary: 'Practice writing down what happened just before and after a walk paused.',
    body: 'Baku stopped beside a gate, turned toward a sound, then continued walking. This example separates the visible actions from a guess about why they happened.',
    lesson: { steps: [
      { id: 'setting', title: 'Describe the setting', body: 'The example took place on the path beside a garden gate.' },
      { id: 'sequence', title: 'Describe the sequence', body: 'Baku paused, turned toward the gate, and then took another step.' },
    ] },
  },
  {
    id: 'demo-lesson-routine', kind: 'lesson', category: 'care', title: 'Keep a daily care note',
    summary: 'Follow one example from breakfast to the afternoon journal.',
    body: 'The example caregiver wrote down when breakfast ended and the time of the next walk. Keeping the times in the note makes the routine easier to revisit.',
    lesson: { steps: [{ id: 'time', title: 'Add the time', body: 'Record the time of the event and a short description of what you observed.' }] },
  },
  {
    id: 'demo-tip-observe', kind: 'tip', category: 'behavior', title: 'Note what changed nearby',
    summary: 'A door opening and a pause in the walk are two separate observations.',
    body: 'In this field note, a gate opens just before Baku pauses. Write both observations down separately so someone else can follow the sequence.',
  },
  {
    id: 'demo-guide-food', kind: 'guidance', category: 'nutrition', title: 'Read a meal record',
    summary: 'Trace the amount in a sample bowl back to the example package label.',
    body: 'The sample breakfast contains 55 g of food. Its example label lists 360 kcal per 100 g, so this entry contributes 198 kcal to the journal. The numbers belong to this fictional meal.',
  },
  {
    id: 'demo-guide-care', kind: 'guidance', category: 'health', title: 'Prepare a care journal entry',
    summary: 'Bring the time, the activity and your own observations into one note.',
    body: 'The sample note records when a walk started, when it ended, and what the caregiver saw along the way. A journal can preserve those details for a future conversation.',
  },
  {
    id: 'demo-plan-walk', kind: 'plan', category: 'exercise', title: 'A short sniff walk',
    summary: 'Explore a sample plan split into walking, play and training.',
    body: 'The example has three separate activities. Their durations illustrate the plan editor and carry no individual exercise recommendation.',
    exercise_plan: { walk_minutes: 12, play_minutes: 5, training_minutes: 3 },
  },
];

export const demoLibrary = entries.map(entry => ({
  ...entry, title: `Demo · ${entry.title}`, content_version: 1, current_version: 1,
  applicability: 'Fictional example bundled with the local Pawch demo.',
  sources: [{ title: 'Pawch local demo', reference: 'Bundled field journal · v1' }],
}));
