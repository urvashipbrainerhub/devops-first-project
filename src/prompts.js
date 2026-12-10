// Writing prompts and entry templates. Plain data, no database: changing them is a normal PR.

const PROMPTS = [
  'What made you smile today?',
  'What is one thing you learned today?',
  'What are you grateful for right now?',
  'What was the hardest part of today, and how did you handle it?',
  'Who did you talk to today, and what stayed with you?',
  'What would make tomorrow a good day?',
  'What are you worried about? Write it down and let it rest here.',
  'Describe a small moment from today in detail.',
  'What did you do today that your future self will thank you for?',
  'What drained your energy today, and what gave you energy?',
  'What is something you are looking forward to?',
  'What would you tell yourself from one year ago?',
  'What did you spend most of your time on today? Was it worth it?',
  'What is a decision you are putting off? Why?',
  'What surprised you today?',
  'What is one thing you want to remember about this week?',
  'Who helped you recently? How could you thank them?',
  'What made you feel proud lately?',
  'If today had a title, what would it be?',
  'What habit do you want to start, or stop?',
  'Where did you feel calm today?',
  'What is on your mind that you have not said out loud?',
  'What did you eat, read, watch or listen to today that you enjoyed?',
  'What is a problem you solved recently? How did you solve it?',
  'What are three words that describe how you feel right now?',
  'What would you do today if nothing could go wrong?',
  'What did you notice on your way somewhere today?',
  'What is one kind thing you did, or someone did for you?',
  'What is something you changed your mind about?',
  'What do you want more of in your life? What do you want less of?',
];

// Same prompt all day, a new one tomorrow. "day" is "YYYY-MM-DD" in the journal's time zone.
function promptIndex(day) {
  const days = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);
  return ((days % PROMPTS.length) + PROMPTS.length) % PROMPTS.length;
}

// Quill Delta helpers: a heading line, a bullet line, an empty line
const h2 = (text) => [{ insert: text }, { insert: '\n', attributes: { header: 2 } }];
const bullet = () => [{ insert: '\n', attributes: { list: 'bullet' } }];
const blank = () => [{ insert: '\n' }];
const quote = (text) => [{ insert: text }, { insert: '\n', attributes: { blockquote: true } }];

const TEMPLATES = {
  gratitude: {
    name: 'Gratitude',
    emoji: '🙏',
    title: 'Grateful for',
    body: [...h2('Three things I am grateful for'), ...bullet(), ...bullet(), ...bullet(), ...h2('Why they matter'), ...blank()],
  },
  review: {
    name: 'Daily review',
    emoji: '📝',
    title: 'Daily review',
    body: [...h2('What went well'), ...blank(), ...h2('What could be better'), ...blank(), ...h2('Tomorrow I will'), ...bullet()],
  },
  workout: {
    name: 'Workout',
    emoji: '💪',
    title: 'Workout',
    body: [...h2('What I did'), ...bullet(), ...h2('How it felt'), ...blank(), ...h2('Next time'), ...blank(), { insert: '#workout\n' }],
  },
};

// What the new-entry form starts with. Unknown values give a blank entry.
function starter({ template, prompt }) {
  if (template && Object.hasOwn(TEMPLATES, template)) {
    const t = TEMPLATES[template];
    return { key: `t-${template}`, title: t.title, body: { ops: t.body } };
  }
  if (prompt !== null && prompt !== undefined && /^\d{1,3}$/.test(prompt) && Number(prompt) < PROMPTS.length) {
    return { key: `p-${Number(prompt)}`, title: '', body: { ops: [...quote(PROMPTS[Number(prompt)]), ...blank()] } };
  }
  return { key: '', title: '', body: null };
}

module.exports = { PROMPTS, TEMPLATES, promptIndex, starter };
