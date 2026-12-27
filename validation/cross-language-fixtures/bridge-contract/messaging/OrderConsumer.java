package com.example.messaging;

import org.springframework.kafka.annotation.KafkaListener;

public class OrderConsumer {
    @KafkaListener(topics = "orders")
    public void onOrder(String msg) {
        // handle order message
    }
}
