package com.acme.claim

import java.util.concurrent.TimeUnit
import org.grails.datastore.mapping.model.PersistentEntity

class ClaimSubject {
    TimeUnit waitUnit

    PersistentEntity entity
}
