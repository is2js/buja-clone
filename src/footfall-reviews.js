// Dates of the source reviews documented in docs/clinic-{admin,trade}-footfall.md.
// A different statistical period needs its own review before we display a date.
const reviews = [
  ['https://data.seoul.go.kr/dataList/OA-15568/S/1/datasetView.do', '2026년 2분기', '2026-12-01'],
  ['https://data.seoul.go.kr/dataList/OA-22178/S/1/datasetView.do', '2026년 2분기', '2026-12-01'],
  ['https://www.data.go.kr/data/15151641/fileData.do', '2025-06', '2026-12-01'],
];

export function footfallReviewDate(sourceUrl, period) {
  return reviews.find(([url, observedPeriod]) => url === sourceUrl && observedPeriod === period)?.[2];
}
