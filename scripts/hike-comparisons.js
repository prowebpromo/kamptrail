'use strict';
const {helpers:{esc}} = require('./build-state-pages.js');

// Only compare trails from the current guide's reviewed set. Keep qualifiers
// with their own trail and keep comparisons out of the planner selection.
function compareHikes(heading, trails, current, path, detail) {
  return '<h2>' + esc(heading) + '</h2><ul>' + trails.filter(t => t.id !== current.id)
    .map(t => '<li><a href="/' + esc(path(t)) + '">' + esc(t.name) + '</a> · ' +
      esc(detail(t)) + '</li>').join('') + '</ul>';
}

module.exports = {compareHikes};
