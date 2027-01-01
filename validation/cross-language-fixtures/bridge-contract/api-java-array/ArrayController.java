package com.example.orders;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ArrayController {
    @GetMapping({"/api/a", "/api/b"})
    public String both() {
        return "x";
    }

    @RequestMapping(value = "/api/c", method = {RequestMethod.GET, RequestMethod.POST})
    public String verbs() {
        return "x";
    }
}
