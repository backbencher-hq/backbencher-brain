package com.example.app

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RestController

@RestController
class UserRoutes {
    @GetMapping("/api/users/{id}")
    fun getUser(@PathVariable id: Long): String = "user"
}
