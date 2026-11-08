if('serviceWorker' in navigator && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')){
    window.addEventListener('load',()=>navigator.serviceWorker.getRegistrations()
    .then(registrations => Promise.all(
        registrations
            .filter(reg => reg.scope.startsWith(location.origin + '/'))
            .map(reg => reg.unregister())
    ))
    .catch(()=>{}),{once:true});
}
