// Existing books use the first placement's ID as the live widget's ID.
const widgetIdOf = (panel) => panel.widgetId ?? panel.id;

module.exports = { widgetIdOf };
