/** The Vaenue mark: two rounded strokes that form a "V" (from the brand SVG). Colour: #003EA8. */
const VIEWBOX = '0 0 123.30732 98.544662';
const TRANSFORM = 'translate(-26.69735,-109.14264)';
const PATHS = [
  'm 131.77337,109.1551 c -4.45664,-0.19894 -8.86731,1.99106 -11.33574,6.09782 l -30.671531,51.02841 11.504731,19.14043 c 3.59046,5.97347 1.67245,13.67258 -4.301036,17.26303 l -6.193421,3.72277 c -0.08961,0.0539 -0.179388,0.10623 -0.269751,0.15761 5.727388,2.5406 12.542978,0.48207 15.857448,-5.03225 l 41.83156,-69.59523 c 3.59044,-5.97347 1.67243,-13.6731 -4.30103,-17.26355 l -6.19342,-3.72277 c -1.86671,-1.12201 -3.90206,-1.70585 -5.92781,-1.79627 z',
  'm 44.928524,109.1985 c -2.025748,0.0904 -4.060579,0.67478 -5.927287,1.79679 l -6.19342,3.72277 c -5.973467,3.59045 -7.891994,11.28956 -4.301547,17.26303 l 41.831556,69.59575 c 3.590447,5.97347 11.290078,7.892 17.263545,4.30155 l 6.193421,-3.72277 c 5.973467,-3.59045 7.891478,-11.28956 4.301029,-17.26303 L 56.264266,115.29684 c -2.468433,-4.10676 -6.879098,-6.29727 -11.335742,-6.09834 z',
];
function markPaths(color = 'currentColor') {
  return `<g transform="${TRANSFORM}" fill="${color}">${PATHS.map((d) => `<path d="${d}"/>`).join('')}</g>`;
}
function svg(color = 'currentColor', size) {
  const dim = size ? ` width="${Math.round(size * 1.25)}" height="${size}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX}"${dim} role="img" aria-label="Vaenue">${markPaths(color)}</svg>`;
}
module.exports = { VIEWBOX, TRANSFORM, PATHS, markPaths, svg, BLUE: '#003EA8' };
