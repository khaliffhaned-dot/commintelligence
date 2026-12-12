// Measure: Methodology & Ethics, as a React screen. The text is the platform's own disclosure of how it maps to the AMEC Barcelona
// Principles V4.0 (2025); the two live cards (data quality, AI tag accuracy) come from /api/report and say "Unavailable" when it fails.
import type { ReactNode } from 'react';

export interface DataQuality { total: number; tagged: number; withAudience: number }
export interface TagRate { reviewed: number; rate: number | null; low: number | null; high: number | null }
export type TagReview = Record<'sentiment' | 'sector' | 'audience', TagRate>;

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

// The seven principles in the order and words of Barcelona Principles V4.0 (AMEC, 2025). Each line says what the platform does and what it does not.
export const PRINCIPLES: [string, string, string, string][] = [
    ['1', 'Setting clear, measurable objectives is a critical prerequisite', 'Measure → Objectives: each has a metric, a target, a scope and a window, tracked against real coverage. Objectives that name an advertising value equivalent are refused. Not yet: a stored review date, which V4 asks for (SMARTER: Evaluated and Reviewed). Review objectives yourself as the work changes.', 'Partial'],
    ['2', 'Defining and understanding all stakeholder audiences', 'Each article is tagged by AI with the audience it chiefly concerns, and you can filter and report by it. The platform does not run audience research or surveys: enter findings from your own research under Outcomes & Impact.', 'Partial (AI-tagged)'],
    ['3', 'Measuring all relevant channels', 'Always on: news from about forty Malaysian outlets by RSS, each linked to the original. Optional, when the operator switches them on: GNews, YouTube comments, Reddit, public Telegram channels, Threads search, Bluesky, Google Alerts by email, and a short list of public pages. Not covered: Facebook, Instagram, LinkedIn, TikTok, X, broadcast and podcasts, so results are not the whole conversation.', 'Partial'],
    ['4', 'Qualitative and quantitative analysis', 'Counts, shares and trends (quantitative) sit beside the linked headlines and your own analyst notes and tag reviews (qualitative). AI tags are suggestions: check them with “Looks right” or correct them, and the accuracy figure below shows how often the AI was right.', 'Partial'],
    ['5', 'Invalid measures such as AVEs are not used', 'The platform computes no advertising value equivalent. Indicator and objective names that use AVE or its other names (ACE, ASR, EAV, EMV, EVR, MAV, PRV, “earned media value”, “PR value”) are refused. Impact is judged against your objectives, not a notional ad price.', 'Supported'],
    ['6', 'Reporting outputs, outcomes and impact', 'Outputs and some out-takes are measured from coverage. Out-takes such as survey recall, outcomes and organisational impact are entered by your team, with a date and a source, because coverage cannot show them. Outcomes & Impact checks the balance and says what is missing. Results are described as a contribution, not sole cause.', 'Partial'],
    ['7', 'Ethics, governance and transparency with data, methods and technology', 'This page discloses sources, method, AI use and limits. Every change is in the audit log, each organisation sees only its own data, AI tags are labelled as estimates, Verify keeps an append-only evidence log, and AI output is never merged into measured figures. Not yet: a written policy for how bot or low-trust social accounts are classified, and a sampling statement per report.', 'Partial'],
];

const badgeClass = (status: string) => (status === 'Supported' ? 'badge-success' : status === 'Partial' ? 'badge-ghost' : 'badge-error');

function Card({ title, children, wide = false, scroll = false }: { title: string; children: ReactNode; wide?: boolean; scroll?: boolean }) {
    return (
        <div className="card" style={wide ? { gridColumn: '1 / -1' } : undefined}>
            <div className="card-body pb-0"><h3>{title}</h3></div>
            <div className="card-body" style={scroll ? { overflowX: 'auto' } : undefined}>{children}</div>
        </div>
    );
}

const Unavailable = () => <p className="text-secondary">Unavailable right now.</p>;
const Metric = ({ label, value }: { label: string; value: ReactNode }) => (
    <div className="propagation-metric"><span className="propagation-metric__label">{label}</span><span className="propagation-metric__value">{value}</span></div>
);

export function Methodology({ quality, tagReview }: { quality: DataQuality | null; tagReview: TagReview | null }) {
    return (
        <>
            <div className="view-header"><div>
                <h2>Methodology &amp; Ethics</h2>
                <p className="text-secondary">How this platform maps to the AMEC Barcelona Principles V4.0 (2025), and what its data can and cannot tell you.</p>
            </div></div>
            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <div className="card-body pb-0"><h3>Barcelona Principles V4.0: coverage in this platform</h3></div>
                <div className="card-body" style={{ overflowX: 'auto' }}>
                    <table className="table table-sm">
                        <thead><tr><th>#</th><th>Principle and how it is applied</th><th>Status</th></tr></thead>
                        <tbody>{PRINCIPLES.map(([n, title, how, status]) => (
                            <tr key={n}><td data-label="#">{n}</td><td data-label="Principle and how it is applied"><strong>{title}</strong><div className="text-secondary">{how}</div></td><td data-label="Status"><span className={`badge ${badgeClass(status)}`}>{status}</span></td></tr>
                        ))}</tbody>
                    </table>
                </div>
            </div>
            <div className="insights-grid">
                <Card title="Data and method"><div className="ai-report-section"><ul>
                    <li><strong>Sources:</strong> RSS feeds from about forty Malaysian outlets (the list is in News Sources), each linked to the original article. Social, when the operator enables it: public YouTube comments and Reddit posts through their official APIs, public Telegram channels, Threads search results and Bluesky posts that name a watched client. Social posts are kept 14 days. Which sources a report drew on is your choice to disclose: state it when you share one.</li>
                    <li><strong>GNews (optional):</strong> when enabled, Malaysian headlines in English, Chinese and Tamil (the service does not support Malay), delayed by up to 12 hours on its free plan. The free plan is for non-commercial use only.</li>
                    <li><strong>Pulling:</strong> on a schedule (news every 5 minutes) and on demand by organisation owners. A failed run leaves a gap until the next one, so check the freshest article date before reporting.</li>
                    <li><strong>AI tagging:</strong> an AI model assigns sector, sentiment, audience and risk from the headline only, not the full text. These are estimates, labelled as such, and a person should check them before a report is relied on. Tags you correct are used in your own figures.</li>
                    <li><strong>De-duplication:</strong> articles are matched by URL. Near-identical headlines are grouped in the Monitor feed, but reports count articles, so a story that many outlets carry counts once per outlet.</li>
                </ul></div></Card>
                <Card title="Data quality (last 90 days)">
                    {quality ? <>
                        <Metric label="Articles stored" value={quality.total} />
                        <Metric label="AI-tagged" value={pct(quality.tagged, quality.total)} />
                        <Metric label="With audience label" value={pct(quality.withAudience, quality.total)} />
                    </> : <Unavailable />}
                </Card>
                <Card title="AI tag accuracy (your reviews)">
                    {tagReview ? <>
                        <table className="table table-sm">
                            <thead><tr><th>Tag</th><th>Reviewed</th><th>AI was right</th><th>Range*</th></tr></thead>
                            <tbody>{(['sentiment', 'sector', 'audience'] as const).map((f) => {
                                const t = tagReview[f];
                                return <tr key={f}><td>{f}</td><td>{t.reviewed}</td><td>{t.rate === null ? '—' : t.rate + '%'}</td><td>{t.low === null ? '—' : t.low + '–' + t.high + '%'}</td></tr>;
                            })}</tbody>
                        </table>
                        <p className="text-secondary">From the tags your organisation has confirmed or corrected in Client Coverage. *A range that reflects how few reviews there are: with only a handful, treat the figure as indicative. These figures describe the AI's headline tagging, not the quality of any client's coverage.</p>
                    </> : <Unavailable />}
                </Card>
                <Card title="Evaluation framework: where each stage comes from" scroll>
                    <table className="table table-sm">
                        <thead><tr><th>Stage</th><th>In this platform</th></tr></thead>
                        <tbody>
                            <tr><td>Objectives</td><td>Set per client or for all coverage (Objectives &amp; Report). <em>Measured.</em></td></tr>
                            <tr><td>Inputs</td><td>Budget, hours and similar. <em>Entered</em> under Outcomes &amp; Impact.</td></tr>
                            <tr><td>Activities</td><td>Pitches sent and covered (Engage). <em>Measured.</em> Other activities <em>entered</em>.</td></tr>
                            <tr><td>Outputs</td><td>Mentions, sources and share of voice. <em>Measured</em> from coverage.</td></tr>
                            <tr><td>Out-takes</td><td>Tone of coverage. <em>Measured.</em> Survey recall or awareness <em>entered</em>.</td></tr>
                            <tr><td>Outcomes</td><td>Changes in attitude or behaviour. <em>Entered</em> only: coverage cannot show them.</td></tr>
                            <tr><td>Organisational impact</td><td>Results for the organisation. <em>Entered</em> only, with its date and source.</td></tr>
                        </tbody>
                    </table>
                </Card>
                <Card title="Limits to keep in mind" wide><div className="ai-report-section"><ul>
                    <li>Tags are machine-generated from headlines and are sometimes wrong. In Client Coverage you can confirm or correct each mention's sentiment: corrections apply to your own numbers and feed the accuracy figure on this page. Spot-check before using a number in a client report.</li>
                    <li>Coverage is mainly news, so this is not public opinion and not polling. Outcomes and impact are not measured from coverage: they appear in the report only when your team enters them under Outcomes &amp; Impact.</li>
                    <li>Sentiment describes the tone of an article, not the opinion of a stakeholder audience.</li>
                    <li>Small samples (low n) swing wildly; the sample size is shown beside every measured value.</li>
                    <li><strong>Why no AVE:</strong> the Barcelona Principles say invalid measures such as advertising value equivalents should not be used. AVEs convert coverage into a notional ad price and say nothing about outcome or impact. AMEC lists their other names, such as EMV and PR value: they are the same flawed idea.</li>
                    <li><strong>Contribution, not attribution:</strong> coverage and entered measures can show that communication contributed to a change. They cannot show it was the only cause, because policy, the economy and competitors also act (Macnamara, MEL Manual, 2024).</li>
                    <li><strong>Learning:</strong> measurement should end in a decision. After each report, write down what to change in the next plan; V4 asks that learnings feed back into planning.</li>
                </ul></div></Card>
            </div>
            <p className="text-secondary" style={{ marginTop: '1rem' }}>References: AMEC Barcelona Principles V4.0 (2025), amecorg.com; Macnamara, J. (2024), Jim Macnamara’s MEL Manual for Public Communication, CC BY 4.0. Paraphrased; read the originals for the full text.</p>
        </>
    );
}
