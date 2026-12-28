/** The Vaenue mark: a rounded Baloo-style lowercase "v". Colour: #003EA8. */
const VIEWBOX = '0 0 160 160';
const MARK = 'M25.4 57.52A13 13 0 0 1 46.6 42.48L80 89.54L113.4 42.48A13 13 0 0 1 134.6 57.52L90.6 119.52A13 13 0 0 1 69.4 119.52Z';
function markPaths(color = 'currentColor') {
  return `<path fill="${color}" d="${MARK}"/>`;
}
function svg(color = 'currentColor', size) {
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEWBOX}"${dim} role="img" aria-label="Vaenue">${markPaths(color)}</svg>`;
}
module.exports = { VIEWBOX, markPaths, svg, MARK, BLUE: '#003EA8' };
