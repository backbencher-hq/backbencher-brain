package com.example.messaging

class OrderPublisher(private val kafkaTemplate: KafkaTemplate<String, String>) {
    fun publish() {
        kafkaTemplate.send("orders", "payload")
    }
}
