const app = require('./app');
const { PORT } = require('./config');
const { initReminderCron } = require('./cron/reminder.cron');

app.listen(PORT, () => {
    console.log(`[SERVER] MAS Bot Client is successfully running on port ${PORT}`);
    initReminderCron();
});