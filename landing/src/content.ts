// The translations are written to read aloud well. In BM, sahkan stays
// attached to its object (kesan sebenar...), which reads more naturally here
// than breaking the line; on the live site EN keeps "verify" in script.

export const brand = {
  name: 'PRVAiL',
  tagline: 'Communications intelligence for Malaysia',
}

export const nav = {
  links: [
    { label: 'What it does', href: '#what-it-does' },
    { label: 'Trust', href: '#trust' },
    { label: 'Beta tester', href: '#beta' },
  ],
  signIn: { label: 'Sign in', href: '#' },
  cta: { label: 'Request early access', href: '#beta' },
}

export const ticker = {
  label: 'LIVE',
  newest: 'newest 13 min ago',
  items: [
    { source: 'Utusan Malaysia', title: 'FWD C-Defender menyokong rakyat Malaysia dengan perlindungan penyakit kritikal', when: '13 min ago' },
    { source: 'New Straits Times', title: 'Police: Kuala Kangsar temple ceremony application failed to meet requirements', when: '54 min ago' },
    { source: 'Harian Metro', title: 'Kebijaksanaan pemimpin cetus kebangkitan, legasi Heydar Aliyev dikenang', when: '58 min ago' },
    { source: 'Berita Harian', title: 'Polis nafi halang upacara keagamaan di Kuala Kangsar', when: '58 min ago' },
    { source: 'SoyaCincau', title: 'Vivo V80 FE lands in Malaysia with three 50MP ZEISS cameras for RM2,399', when: '1 h ago' },
    { source: 'Free Malaysia Today', title: 'Saya dah maafkan DAP tetapi mereka serang GPS lagi, kata Abang Jo', when: '1 h ago' },
    { source: 'Dayak Daily', title: '2GW power boost for Kuching, Samajaya and upcoming Tanjung Embang aerotropolis', when: '1 h ago' },
    { source: '东方日报', title: '网传私人诊所拒救患者 卫部：将进行调查', when: '1 h ago' },
  ],
}

export const hero = {
  badge: 'Early access open · for Malaysian comms teams',
  languages: [
    {
      code: 'EN',
      lines: ['Turn noise', 'into proof and verify', 'your work’s real impact.'],
    },
    {
      code: 'BM',
      lines: ['Tukar bunyi bising', 'kepada bukti, dan sahkan', 'kesan sebenar kerja anda.'],
    },
    {
      code: '中文',
      lines: ['把噪音变成证据，', '并验证你工作的', '真实影响。'],
    },
    {
      code: 'தமிழ்',
      lines: ['இரைச்சலை சான்றாக மாற்றி,', 'உங்கள் வேலையின்', 'உண்மையான தாக்கத்தைச் சரிபாருங்கள்.'],
    },
  ],
  scriptWord: 'verify',
  description:
    'We capture Malaysian news in four languages every five minutes, plus your clients’ own talks on WhatsApp, Facebook, Threads and Telegram. Every mention keeps its source, every race, religion and royalty risk is flagged, and every report rests on evidence you can open.',
  primary: { label: 'Request early access', href: '#beta' },
  secondary: { label: 'See it in action', href: '#what-it-does' },
  footnote: 'By invitation, for beta testers. Every figure links to its source, and every AI estimate is labelled as one.',
}

export const whatItDoes = {
  title: 'What it does',
  description:
    'Start each day with what needs your attention, with the source behind every line. Built for Malaysian corporate-affairs teams and PR agencies. Measurement is structured around the AMEC Integrated Evaluation Framework.',
  items: [
    {
      term: 'Today',
      body: 'A single screen for what needs action today: stories that name your clients, risk signals, pitches awaiting follow-up and pending approvals, with the last 24 hours of coverage and the week’s sentiment above.',
    },
    {
      term: 'Coverage',
      body: 'News in English, Bahasa Melayu, 中文 and தமிழ் is collected automatically every 5 minutes. Every mention of a client is clipped with a link to the original article, with no manual pulling or pasting. Worldwide social buzz and audio or video clips are added on demand.',
    },
    {
      term: 'Channels',
      body: 'Go beyond the news. Connect a client’s own WhatsApp Business number, Facebook Page or Threads profile, or connect Telegram (public channels and groups with the bot). Telegram updates arrive as they are posted and are AI-tagged immediately. Only the text, link and time are kept: no names, no phone numbers.',
    },
    {
      term: 'Protect',
      body: '3R Watch flags headlines on race, religion and royalty and identifies which of your clients they name. It is a keyword reading, not a finding: review the story before acting. A holding-statement draft is one click away. On a live alert, owners can also have a WhatsApp message sent to the people they name.',
    },
    {
      term: 'Verify',
      body: 'Check a claim against the coverage behind it. Results are leads, not verdicts, and each links to its source.',
    },
    {
      term: 'Report',
      body: 'A daily AI summary, plus weekly and monthly reports with a written summary, exportable as PDF. Share an approved report with a client through a private link that you can revoke. No AVEs, ever.',
    },
    {
      term: 'Respond',
      body: 'Draft statements and pitches, identify journalists from their bylines, track follow-ups and route drafts through approvals so nothing is released unsigned. In the Newsroom, pick a client, give the AI a brief and get a press release draft in your language to edit, approve and publish. Ask V.Ai about your own coverage: answers come from your data, with each story cited.',
    },
  ],
}

export const trust = {
  title: 'Clear about what it knows, and what it doesn’t',
  items: [
    {
      term: 'Built by',
      body: 'M. Khaliff, a Malaysian PR practitioner who leads Ethics and Standards on a subcommittee of the Public Relations Practitioners Society of Malaysia. PRVAIL is his personal project, independent of the Society.',
    },
    { term: 'Sources', body: 'Every figure links to the stored article behind it.' },
    { term: 'AI', body: 'AI output and estimates are always labelled as AI-assisted.' },
    { term: 'Privacy', body: 'Each organisation’s data is separate, with Owner, Member and Viewer roles.' },
    {
      term: 'Built on',
      body: 'Cloudflare for hosting and storage, with Claude, Qwen, DeepSeek, Meta and Google models, and GitHub for the code. So you know where your data is handled.',
    },
    {
      term: 'Retention',
      body: 'Social, WhatsApp, Facebook, Threads and Telegram text is deleted after 14 days. No author names or IDs are stored.',
    },
  ],
  coverage: {
    covered: [
      'Malaysian news outlets',
      'Google News Malaysia',
      'Telegram public channels and bot groups (live)',
      'WhatsApp Business (client-paired)§',
      'Broadcast, podcast and video clips you add‡',
    ],
    coming: [
      'Facebook Page mentions',
      'Threads mentions',
      'YouTube comments',
      'Reddit posts',
      'Instagram',
      'X / TikTok social buzz',
      'Live broadcast capture',
    ],
    notes: [
      '* When connected.',
      '§ Only the client’s own paired WhatsApp Business number; private groups are never scraped.',
      '¶ Pages and profiles your organisation owns and connects, and Telegram groups where the bot has been added; private chats are never read.',
      'Worldwide counts and mood, checked on demand: a small local brand may show little or nothing.',
      '‡ Transcribed from clips you upload, with mentions and sentiment found in them; PRVAIL does not record live broadcasts.',
      'Results are not the whole conversation. Anything under Coming soon is being built and is not monitored today.',
    ],
  },
}

export const beta = {
  kicker: 'Beta tester',
  title: 'Join the early-access programme',
  intro:
    'PRVAIL is in early access and open to a limited group of Malaysian communications and PR professionals. Add a client’s website and its coverage begins to populate within minutes.',
  points: [
    {
      label: 'What you receive:',
      body: 'the full product, not a demonstration, and direct access to the team building it.',
    },
    {
      label: 'What we ask:',
      body: 'use it on one live client for a week and tell us what is useful and what is not. The Feedback button is available on every screen.',
    },
    {
      label: 'What you influence:',
      body: 'our roadmap. Your invitation states the length of your trial.',
    },
  ],
  contact: {
    lead: 'Questions or feedback:',
    email: 'hello@prvail.my',
    phone: '+60 17-236 2137',
  },
  invite: { label: 'I have an invite code', prompt: 'Already invited?' },
  primary: { label: 'Request early access', href: '#beta' },
}

export const betaForm = {
  title: 'Request early access',
  intro:
    'Tell us where to reach you. We only use this address to reply about early access.',
  fields: {
    name: { label: 'Your name', placeholder: 'e.g. Aina Rahman', autoComplete: 'name' },
    email: { label: 'Work email', placeholder: 'you@company.com.my', autoComplete: 'email' },
    org: { label: 'Organisation', placeholder: 'Company or agency', autoComplete: 'organization' },
    note: {
      label: 'What will you try it on?',
      placeholder: 'One live client, a sector, or one question you want answered.',
    },
    invite: { label: 'Do you have an invitation code?', hint: 'Optional. Add it here if you received one.' },
  },
  submit: 'Send request',
  sending: 'Sending…',
  sent: {
    title: 'Request received',
    body: 'Thank you. We will reply to your email shortly.',
  },
  errors: {
    fallback: 'We could not send your request just now. Please email hello@prvail.my instead.',
    network: 'We could not send your request because the connection failed. Please email hello@prvail.my instead.',
    invalid: {
      email: 'Enter a valid email address.',
      org: 'Tell us your organisation or agency.',
      note: 'Tell us, in a few words, what you will try it on.',
    },
  },
}

export const footer = {
  blurb: 'Know what Malaysia is saying about you, intercept before it spreads.',
  cta: { label: 'Request early access', href: '#beta' },
  columns: [
    {
      title: 'Explore',
      links: [
        { label: 'What it does', href: '#what-it-does' },
        { label: 'Trust and safeguards', href: '#trust' },
        { label: 'Become a beta tester', href: '#beta' },
      ],
    },
    {
      title: 'Connect',
      links: [
        { label: 'Muhammad Khaliff on LinkedIn', href: '#' },
        { label: 'YouTube @mkh5839', href: '#' },
        { label: 'hello@prvail.my', href: 'mailto:hello@prvail.my' },
        { label: '+60 17-236 2137', href: 'tel:+60172362137' },
      ],
    },
    {
      title: 'Legal',
      links: [
        { label: 'Terms of Service', href: '#' },
        { label: 'Privacy Policy', href: '#' },
        { label: 'Responsible AI and Legal Notice', href: '#' },
      ],
    },
  ],
  laws: {
    title: 'Built for Malaysia, with the law in mind',
    items: [
      { code: 'PDPA 2010', name: 'Personal Data Protection Act 2010' },
      { code: 'CMA 1998', name: 'Communications and Multimedia Act 1998' },
      { code: 'CSA 2024', name: 'Cyber Security Act 2024' },
    ],
    note: 'The laws we design around. Not a certification or a statement of compliance, and not legal advice.',
  },
  disclaimer:
    'AI results can be wrong and are not legal, financial or forensic advice. Product names and logos belong to their owners; no endorsement is implied. Read the full notice.',
  legal: '© 2026 MetiKulos. All Rights Reserved.',
}
