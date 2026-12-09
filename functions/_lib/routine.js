// Routine bulletins: MetMalaysia weather warnings and traffic notices that arrive many times a day and are rarely news for a client.
// They are flagged, never deleted: the feed hides them by default and a person can show them again. A flood that has already happened,
// a storm that caused deaths or damage, or a disruption to a client is NOT routine, so a headline that reports consequences is kept.
const ROUTINE = /\b(ribut petir|hujan lebat|amaran cuaca|amaran ribut|amaran hujan|amaran angin|ramalan cuaca|cuaca (?:buruk|hari ini|esok)|thunderstorm warning|weather warning|weather forecast|metmalaysia (?:warns|forecasts|says|issues)|met(?:malaysia)? (?:dept|department) warns|heavy rain (?:warning|expected|forecast)|hujan (?:sepanjang|petang|di beberapa)|jerebu|haze (?:update|reading|api)|bacaan (?:api|indeks pencemaran)|trafik (?:sesak|lancar|terkini)|traffic (?:update|jam|condition|dispersal)|plus (?:traffic|highway) update|lalu lintas)\b|雷暴|天气预报|豪雨|交通/i;
const CONSEQUENCE = /\b(dead|death|killed|mati|maut|korban|meninggal|banjir (?:kilat )?(?:melanda|landa|teruk)|flood(?:s|ed|ing)? (?:hit|hits|strike|strikes|displace\w*|evacuat\w*)|evacuat\w*|dipindahkan|tanah runtuh|landslide|collapse\w*|roboh|damage[sd]?|rosak|losses?|kerugian|tumbang|stranded|terkandas)\b/i;

/** True for a routine weather or traffic bulletin. A headline that reports deaths, damage or evacuation is not routine. */
export function isRoutineAlert(title) {
    const s = String(title || '');
    return ROUTINE.test(s) && !CONSEQUENCE.test(s);
}
