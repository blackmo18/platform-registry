/** Message brokers a queue or topic can run on, and how AsyncAPI names their protocols. */
export const BROKERS = ["sqs", "sns", "kafka", "rabbitmq", "eventbridge", "pubsub", "nats", "redis", "websocket", "mqtt", "pulsar", "azure-service-bus", "webhook"] as const;
export type Broker = (typeof BROKERS)[number];

export const BROKER_LABEL: Record<Broker, string> = {
  sqs: "SQS", sns: "SNS", kafka: "Kafka", rabbitmq: "RabbitMQ", eventbridge: "EventBridge", pubsub: "Pub/Sub", nats: "NATS",
  redis: "Redis", websocket: "WebSocket", mqtt: "MQTT", pulsar: "Pulsar", "azure-service-bus": "Service Bus", webhook: "Webhook",
};

/** Queues that take their messages from another broker's channel: an SQS queue subscribed to an SNS topic or an EventBridge bus. */
export const subscribesTo = (queue: Broker, channel: Broker): boolean => queue === "sqs" && (channel === "sns" || channel === "eventbridge");

/** AsyncAPI binding keys and server protocols → broker. Unknown protocols give no broker. */
export const FROM_ASYNCAPI: Record<string, Broker> = {
  sqs: "sqs", sns: "sns", kafka: "kafka", "kafka-secure": "kafka", amqp: "rabbitmq", amqps: "rabbitmq", amqp1: "rabbitmq",
  eventbridge: "eventbridge", googlepubsub: "pubsub", nats: "nats", redis: "redis", ws: "websocket", wss: "websocket",
  mqtt: "mqtt", "secure-mqtt": "mqtt", mqtt5: "mqtt", pulsar: "pulsar", "azure-service-bus": "azure-service-bus",
};

export const brokerOf = (protocol: string | undefined): Broker | undefined => (protocol ? FROM_ASYNCAPI[protocol.toLowerCase()] : undefined);
