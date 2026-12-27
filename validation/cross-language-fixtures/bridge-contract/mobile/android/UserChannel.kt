package com.example.app

import io.flutter.plugin.common.MethodChannel

class UserChannel(private val channel: MethodChannel) {
    fun configure() {
        MethodChannel("com.example.app/users").setMethodCallHandler { call, result ->
            when (call.method) {
                "getUser" -> result.success("user")
            }
        }
    }
}
