// What a CLIENT is: the industry or field chosen when a client is added, grouped for the picker.
// This is separate from SECTORS in intel.js, which is the shorter list the AI uses to tag each news article. Every SECTORS value is
// also a client industry, so clients saved before this list grew stay valid. index.tsx keeps a copy (tests/industries.test.js checks they match).

export const INDUSTRY_GROUPS = [
    ['Government and public life', ['Politics & Political Parties', 'Government & Public Sector', 'Government-Linked Companies (GLC)', 'Regulation & Policy', 'NGOs & Civil Society', 'Religious & Community Bodies']],
    ['Finance', ['Banking & Finance', 'Islamic Finance', 'Insurance & Takaful', 'Investment & Capital Markets', 'Fintech & Payments']],
    ['Energy and resources', ['Oil & Gas', 'Energy & Utilities', 'Renewable Energy', 'Mining & Commodities', 'Plantation & Agriculture']],
    ['Industry and infrastructure', ['Manufacturing & Trade', 'Semiconductors & Electronics', 'Automotive', 'Property & Construction', 'Transport & Logistics', 'Aviation', 'Maritime & Ports', 'Defence & Security']],
    ['Technology and media', ['Technology & Digital', 'Telecom & Media', 'Entertainment & Creative', 'Gaming & Esports']],
    ['Consumer', ['Retail & Consumer', 'Food & Beverage', 'Halal Industry', 'Fashion & Beauty', 'Tourism & Hospitality']],
    ['People and society', ['Healthcare', 'Pharmaceuticals & Biotech', 'Education', 'Sports', 'Public Figure & Personal Brand']],
    ['Other', ['Environment & Climate', 'Legal & Professional Services', 'Other']],
];
export const CLIENT_INDUSTRIES = INDUSTRY_GROUPS.flatMap(([, list]) => list);
