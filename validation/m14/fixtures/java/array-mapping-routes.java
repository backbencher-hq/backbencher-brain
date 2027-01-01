// fixture: java/array-mapping-routes
// A mapping annotation whose route value is an ARRAY declares ONE endpoint per element
// (Spring maps every listed path to the handler). The class prefix composes with each.
package com.acme.web;

@org.springframework.web.bind.annotation.RestController
@org.springframework.web.bind.annotation.RequestMapping("/api")
public class ArrayRouting {
    @org.springframework.web.bind.annotation.GetMapping({"/a", "/b"})
    public String both() { return "x"; }

    @org.springframework.web.bind.annotation.RequestMapping(value = {"/c", "/d"}, method = RequestMethod.POST)
    public String posted() { return "x"; }
}
