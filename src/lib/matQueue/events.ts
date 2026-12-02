import { onMatQueueEvent } from "../domain/matQueue";
import { scheduleQueueNotification } from "../telegram/schedule";

// Every server mutation dispatches through this module, registering once per module
// instance alongside the same domain event bus (also in separate server bundles).
onMatQueueEvent(scheduleQueueNotification);
export { emitMatQueueEvents } from "../domain/matQueue";
