package com.example.app;

import io.flutter.plugin.common.MethodChannel;

public class UserChannelJava {
    private MethodChannel channel;

    public void onAttachedToEngine(Object binding) {
        channel = new MethodChannel(getMessenger(), "com.example.app/users");
        channel.setMethodCallHandler((call, result) -> {
            if (call.method.equals("getUser")) {
                result.success("user");
            } else {
                result.notImplemented();
            }
        });
    }
}
