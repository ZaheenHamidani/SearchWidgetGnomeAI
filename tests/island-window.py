import gi
gi.require_version('Gtk', '4.0')
from gi.repository import Gtk
app = Gtk.Application(application_id='local.zaheen.IslandPreview')
def activate(app):
    win = Gtk.ApplicationWindow(application=app, title='Island Panel window preview')
    win.set_child(Gtk.Label(label='Native GTK window beneath the floating islands'))
    win.maximize()
    win.present()
app.connect('activate', activate)
app.run()
